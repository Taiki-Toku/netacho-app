"""0005(item_opens)の権限と動きの試験(DB を使う)。TST-PREF-11・12。詳細設計 7.5。"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from dbroles import OUTSIDER, USER_A, USER_B, add_item, error_as, run_as, seed_users

ITEM = "2026-12-01-01"


@pytest.fixture
def opens_db(db_urls: tuple[str, str], admin_sql: Any) -> str:
    """利用者3人、記事2本、B の記録1行を用意する。admin の URL を返す。"""
    seed_users(admin_sql)
    add_item(admin_sql, ITEM)
    add_item(admin_sql, "2026-12-01-02")
    admin_sql("insert into public.item_opens (owner_id, item_id) values (%s, %s)", (USER_B, ITEM))
    return db_urls[0]


@pytest.mark.parametrize("query", [
    "select * from public.item_opens",
    "insert into public.item_opens (item_id) values ('2026-12-01-01')",
    "delete from public.item_opens",
])
def test_tst_pref_11_anon_cannot_touch(opens_db: str, query: str) -> None:
    """TST-PREF-11:anon は item_opens を読めず書けない。"""
    import psycopg
    assert issubclass(error_as(opens_db, "anon", None, query), psycopg.errors.InsufficientPrivilege)


def test_tst_pref_11_outsider_and_isolation(opens_db: str) -> None:
    """TST-PREF-11:許可ユーザーでない人は 0 行で入れられない。A は B の行を読めず消せない。"""
    import psycopg
    assert run_as(opens_db, "authenticated", OUTSIDER, "select * from public.item_opens") == []
    err = error_as(opens_db, "authenticated", OUTSIDER, "insert into public.item_opens (item_id) values (%s)", (ITEM,))
    assert issubclass(err, psycopg.errors.InsufficientPrivilege)
    assert run_as(opens_db, "authenticated", USER_A, "select * from public.item_opens") == []
    assert run_as(opens_db, "authenticated", USER_A, "delete from public.item_opens") == [(0,)]
    assert run_as(opens_db, "authenticated", USER_B, "select item_id from public.item_opens") == [(ITEM,)]
    assert run_as(opens_db, "authenticated", USER_B, "delete from public.item_opens") == [(1,)]


@pytest.mark.parametrize("query", [
    "insert into public.item_opens (owner_id, item_id) values ('00000000-0000-4000-8000-00000000000a', '2026-12-01-02')",
    "insert into public.item_opens (item_id, opened_on) values ('2026-12-01-02', '2020-01-01')",
    "update public.item_opens set opened_on = opened_on",
])
def test_tst_pref_12_columns_and_no_update(opens_db: str, query: str) -> None:
    """TST-PREF-12:owner_id・opened_on は入れられず(列の権限)、update もできない。"""
    import psycopg
    assert issubclass(error_as(opens_db, "authenticated", USER_A, query), psycopg.errors.InsufficientPrivilege)


def test_tst_pref_12_insert_defaults_and_same_day(opens_db: str) -> None:
    """TST-PREF-12:item_id だけで入り、本人・今日(日本時間)になる。同じ日の2回目は 23505 で行は増えない。"""
    import psycopg
    from psycopg import sql
    with psycopg.connect(opens_db) as c:
        try:
            c.execute("select set_config('request.jwt.claim.sub', %s, true)", (USER_A,))
            c.execute("""set local request.jwt.claims = '{"aal":"aal2"}'""")
            c.execute(sql.SQL("set local role {}").format(sql.Identifier("authenticated")))
            c.execute("insert into public.item_opens (item_id) values (%s)", (ITEM,))
            row = c.execute("select owner_id::text, opened_on = (now() at time zone 'Asia/Tokyo')::date "
                            "from public.item_opens").fetchone()
            assert row == (USER_A, True)
            with pytest.raises(psycopg.errors.UniqueViolation):
                with c.transaction():
                    c.execute("insert into public.item_opens (item_id) values (%s)", (ITEM,))
            assert c.execute("select count(*) from public.item_opens").fetchone() == (1,)
        finally:
            c.rollback()


@pytest.mark.parametrize("role", ["netacho_sync", "netacho_feed"])
def test_tst_pref_12_sync_roles_cannot_read(opens_db: str, role: str) -> None:
    """TST-PREF-12:同期・フィードのロールは item_opens を読めない。"""
    import psycopg
    err = error_as(opens_db, role, None, "select * from public.item_opens")
    assert issubclass(err, psycopg.errors.InsufficientPrivilege)


def test_0005_twice_fails(opens_db: str) -> None:
    import psycopg
    body = (Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "0005_item_opens.sql").read_text(encoding="utf-8")
    with psycopg.connect(opens_db, autocommit=True) as c:
        with pytest.raises(psycopg.errors.RaiseException):
            c.execute(body)
