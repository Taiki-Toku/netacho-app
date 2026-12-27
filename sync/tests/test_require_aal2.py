"""0007(認証アプリを登録した人に aal2 を求める)の試験(DB を使う)。TST-AUTH2-01〜04。詳細設計 9.2。"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from dbroles import USER_A, USER_B, add_item

ITEM = "2026-12-01-01"
FACTOR_A = "00000000-0000-4000-8000-0000000000fa"
MIGRATION_0007 = Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "0007_require_aal2.sql"

# 本人だけの表・全員で読む表の両方を見る(どれも is_app_user() を通る)
READS = [
    "select count(*) from public.items",
    "select count(*) from public.genres",
    "select count(*) from public.feed_entries",
    "select count(*) from public.user_saves",
    "select count(*) from public.item_opens",
    "select count(*) from public.item_feedback",
]


@pytest.fixture
def aal_db(db_urls: tuple[str, str], admin_sql: Any) -> str:
    """利用者 A・B(許可ユーザー)、記事1本、A・B の保存と記録を1行ずつ用意する。admin の URL を返す。"""
    from dbroles import seed_users
    seed_users(admin_sql)
    # 0007 の要素による判定を単独で確かめるため、A も一般利用者にする。
    admin_sql("update public.app_users set is_owner = false, mfa_required = false where user_id = %s", (USER_A,))
    admin_sql("delete from auth.mfa_factors")
    add_item(admin_sql, ITEM)
    for uid in (USER_A, USER_B):
        admin_sql("insert into public.user_saves (owner_id, item_id) values (%s, %s)", (uid, ITEM))
        admin_sql("insert into public.item_opens (owner_id, item_id) values (%s, %s)", (uid, ITEM))
    return db_urls[0]


def as_user(admin_url: str, uid: str, aal: str, query: str, params: tuple[Any, ...] | None = None) -> list[tuple[Any, ...]]:
    """authenticated で、JWT の sub と aal を入れて流す。変更は残さない。"""
    import psycopg
    with psycopg.connect(admin_url) as c:
        try:
            c.execute("select set_config('request.jwt.claim.sub', %s, true)", (uid,))
            c.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps({"sub": uid, "aal": aal}),))
            c.execute("set local role authenticated")
            cur = c.execute(query, params)
            return cur.fetchall() if cur.description else [(cur.rowcount,)]
        finally:
            c.rollback()


def counts(admin_url: str, uid: str, aal: str) -> list[int]:
    return [as_user(admin_url, uid, aal, q)[0][0] for q in READS]


def test_tst_auth2_01_no_factor_reads_with_aal1(aal_db: str, admin_sql: Any) -> None:
    """TST-AUTH2-01:要素なしの利用者は aal1 で今までどおり読める(自分の保存・記録が見える)。"""
    c = counts(aal_db, USER_A, "aal1")
    assert c[0] >= 1 and c[3] == 1 and c[4] == 1


def test_tst_auth2_02_verified_factor_needs_aal2(aal_db: str, admin_sql: Any) -> None:
    """TST-AUTH2-02:verified の要素がある利用者は aal1 では全部の表で 0 行・書けない。aal2 で読める。ほかの人は今までどおり。"""
    import psycopg
    admin_sql("insert into auth.mfa_factors (id, user_id, status) values (%s, %s, 'verified')", (FACTOR_A, USER_A))
    assert counts(aal_db, USER_A, "aal1") == [0] * len(READS)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        as_user(aal_db, USER_A, "aal1", "insert into public.item_opens (item_id) values (%s)", (ITEM,))
    assert as_user(aal_db, USER_A, "aal1", "delete from public.user_saves") == [(0,)]
    assert as_user(aal_db, USER_A, "aal1", "select public.import_saves(array[%s])", (ITEM,)) == [(0,)]
    with_aal2 = counts(aal_db, USER_A, "aal2")
    assert with_aal2[0] >= 1 and with_aal2[3] == 1 and with_aal2[4] == 1
    # aal の無い JWT は aal1 と同じ扱い
    assert as_user(aal_db, USER_A, "", "select count(*) from public.items") == [(0,)]
    # B(要素なし)は aal1 で読める
    assert counts(aal_db, USER_B, "aal1")[3] == 1


def test_tst_auth2_03_unverified_only_reads_with_aal1(aal_db: str, admin_sql: Any) -> None:
    """TST-AUTH2-03:unverified の要素だけなら aal1 で読める(登録の途中で締め出さない)。"""
    admin_sql("insert into auth.mfa_factors (id, user_id, status) values (%s, %s, 'unverified')", (FACTOR_A, USER_A))
    assert counts(aal_db, USER_A, "aal1")[3] == 1


def test_tst_auth2_03_anon_still_blocked(aal_db: str) -> None:
    """anon は今までどおり is_app_user() を呼べない。"""
    from dbroles import error_as
    import psycopg
    err = error_as(aal_db, "anon", None, "select public.is_app_user()")
    assert issubclass(err, psycopg.errors.InsufficientPrivilege)


def test_tst_auth2_04_twice_fails(db_urls: tuple[str, str], admin_sql: Any) -> None:
    """TST-AUTH2-04:0007 を2回流すと、2回目は何も変えずに失敗する。"""
    import psycopg
    before = admin_sql("select pg_get_functiondef('public.is_app_user()'::regprocedure)")
    with psycopg.connect(db_urls[0]) as c:
        with pytest.raises(psycopg.errors.RaiseException):
            c.execute(MIGRATION_0007.read_text())
    assert admin_sql("select pg_get_functiondef('public.is_app_user()'::regprocedure)") == before
