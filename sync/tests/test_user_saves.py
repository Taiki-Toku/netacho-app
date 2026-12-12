"""0004(user_saves・import_saves)の権限と動きの試験(DB を使う)。TST-PREF-01〜05。詳細設計 7.2。"""

from __future__ import annotations

from typing import Any

import pytest

USER_A = "00000000-0000-4000-8000-00000000000a"
USER_B = "00000000-0000-4000-8000-00000000000b"
OUTSIDER = "00000000-0000-4000-8000-00000000000c"  # auth.users にはいるが app_users にいない
ITEMS = ("2026-12-01-01", "2026-12-01-02", "2026-12-01-03")


@pytest.fixture
def saves_db(db_urls: tuple[str, str], admin_sql: Any) -> str:
    """利用者3人(A・B は許可ユーザー)、記事3本、B の保存1件を用意する。admin の URL を返す。"""
    admin_sql("delete from public.user_saves")
    admin_sql("delete from public.item_opens")
    admin_sql("delete from public.app_users")
    admin_sql("delete from auth.users")
    admin_sql("insert into auth.users (id) values (%s), (%s), (%s)", (USER_A, USER_B, OUTSIDER))
    admin_sql("insert into public.app_users (user_id) values (%s), (%s)", (USER_A, USER_B))
    for item_id in ITEMS:
        admin_sql("insert into public.items (id, date, title, genre) values (%s, %s, 't', 'work')",
                  (item_id, item_id[:10]))
    admin_sql("insert into public.user_saves (owner_id, item_id) values (%s, %s)", (USER_B, ITEMS[0]))
    return db_urls[0]


def _as(admin_url: str, role: str, uid: str | None, query: str,
        params: tuple[Any, ...] | None = None) -> list[tuple[Any, ...]]:
    """role(と JWT の sub)に切り替えて query を流し、結果を返す。変更は残さない(rollback)。"""
    import psycopg
    from psycopg import sql
    with psycopg.connect(admin_url) as c:
        try:
            if uid is not None:
                c.execute("select set_config('request.jwt.claim.sub', %s, true)", (uid,))
            c.execute(sql.SQL("set local role {}").format(sql.Identifier(role)))
            cur = c.execute(query, params)
            rows = cur.fetchall() if cur.description else [(cur.rowcount,)]
            return rows
        finally:
            c.rollback()


def _expect_error(admin_url: str, role: str, uid: str | None, query: str,
                  params: tuple[Any, ...] | None = None) -> type:
    import psycopg
    try:
        _as(admin_url, role, uid, query, params)
    except psycopg.Error as e:
        return type(e)
    pytest.fail(f"{role} で失敗しなかった")


@pytest.mark.parametrize("query", [
    "select * from public.user_saves",
    "insert into public.user_saves (owner_id, item_id) values ('00000000-0000-4000-8000-00000000000a', '2026-12-01-01')",
    "delete from public.user_saves",
    "select public.import_saves(array['2026-12-01-01'])",
])
def test_tst_pref_01_anon_cannot_touch(saves_db: str, query: str) -> None:
    """TST-PREF-01:anon は user_saves を読めず書けず、import_saves を呼べない。"""
    import psycopg
    err = _expect_error(saves_db, "anon", None, query)
    assert issubclass(err, psycopg.errors.InsufficientPrivilege)


def test_tst_pref_02_outsider_sees_nothing(saves_db: str) -> None:
    """TST-PREF-02:app_users に無い利用者は 0 行で、入れられない(import_saves は 0 件)。"""
    import psycopg
    assert _as(saves_db, "authenticated", OUTSIDER, "select * from public.user_saves") == []
    err = _expect_error(saves_db, "authenticated", OUTSIDER,
                        "insert into public.user_saves (item_id) values ('2026-12-01-02')")
    assert issubclass(err, psycopg.errors.InsufficientPrivilege)
    # import_saves も RLS のまま動くので、items が見えず 0 件になる
    assert _as(saves_db, "authenticated", OUTSIDER, "select public.import_saves(array['2026-12-01-02'])") == [(0,)]


def test_tst_pref_03_owner_isolation(saves_db: str, admin_sql: Any) -> None:
    """TST-PREF-03:A は B の行を読めず消せず、B の owner_id では入れられない。自分の行は入れられる。"""
    import psycopg
    assert _as(saves_db, "authenticated", USER_A, "select item_id from public.user_saves") == []
    assert _as(saves_db, "authenticated", USER_A, "delete from public.user_saves") == [(0,)]
    err = _expect_error(saves_db, "authenticated", USER_A,
                        "insert into public.user_saves (owner_id, item_id) values (%s, '2026-12-01-02')", (USER_B,))
    assert issubclass(err, psycopg.errors.InsufficientPrivilege)
    # owner_id を送らなければ、既定で自分の行になる
    rows = _as(saves_db, "authenticated", USER_A,
               "insert into public.user_saves (item_id) values ('2026-12-01-02') returning owner_id::text")
    assert rows == [(USER_A,)]
    # B は自分の行を読めて消せる
    assert _as(saves_db, "authenticated", USER_B, "select item_id from public.user_saves") == [(ITEMS[0],)]
    assert _as(saves_db, "authenticated", USER_B, "delete from public.user_saves") == [(1,)]
    # rollback したので、B の行は残っている
    assert admin_sql("select count(*) from public.user_saves") == [(1,)]


@pytest.mark.parametrize(("role", "uid", "query"), [
    ("authenticated", USER_B, "update public.user_saves set saved_at = now()"),
    ("netacho_sync", None, "select * from public.user_saves"),
    ("netacho_feed", None, "select * from public.user_saves"),
    ("netacho_sync", None, "select public.import_saves(array['2026-12-01-01'])"),
])
def test_tst_pref_04_no_update_no_other_roles(saves_db: str, role: str, uid: str | None, query: str) -> None:
    """TST-PREF-04:authenticated は update できない。同期のロールは読めず、関数も呼べない。"""
    import psycopg
    err = _expect_error(saves_db, role, uid, query)
    assert issubclass(err, psycopg.errors.InsufficientPrivilege)


def test_tst_pref_05_import_saves(saves_db: str) -> None:
    """TST-PREF-05:無い id・重複・保存済みは飛ばし、入れた件数を返し、並び(先頭が古い)を保つ。"""
    ids = ["2026-12-01-03", "2099-01-01-01", "2026-12-01-01", "2026-12-01-03", "2026-12-01-02"]
    import psycopg
    from psycopg import sql
    with psycopg.connect(saves_db) as c:
        try:
            c.execute("select set_config('request.jwt.claim.sub', %s, true)", (USER_B,))
            c.execute(sql.SQL("set local role {}").format(sql.Identifier("authenticated")))
            # B は 01 を保存済み → 入るのは 03 と 02 の2件
            assert c.execute("select public.import_saves(%s)", (ids,)).fetchone() == (2,)
            rows = c.execute("select item_id from public.user_saves where item_id <> '2026-12-01-01' "
                             "order by saved_at").fetchall()
            assert rows == [("2026-12-01-03",), ("2026-12-01-02",)]
            assert c.execute("select public.import_saves(%s)", ([],)).fetchone() == (0,)
        finally:
            c.rollback()


def test_tst_pref_05_import_saves_limit(saves_db: str) -> None:
    """TST-PREF-05:501 件は例外で、何も入らない。"""
    import psycopg
    err = _expect_error(saves_db, "authenticated", USER_A, "select public.import_saves(%s)",
                        ([f"2026-12-01-{i % 100:02d}" for i in range(501)],))
    assert issubclass(err, psycopg.errors.RaiseException)


def test_tst_pref_05_import_saves_2d(saves_db: str) -> None:
    """TST-PREF-05:2次元の配列は例外(件数の上限をすり抜けない)。"""
    import psycopg
    err = _expect_error(saves_db, "authenticated", USER_A,
                        "select public.import_saves(array[array['2026-12-01-01'], array['2026-12-01-02']])")
    assert issubclass(err, psycopg.errors.RaiseException)


def test_0004_twice_fails(saves_db: str) -> None:
    """0004 を2回流すと失敗する(適用済みの印)。"""
    from pathlib import Path

    import psycopg
    path = Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "0004_user_saves.sql"
    body = path.read_text(encoding="utf-8")
    with psycopg.connect(saves_db, autocommit=True) as c:
        with pytest.raises(psycopg.errors.RaiseException):
            c.execute(body)
