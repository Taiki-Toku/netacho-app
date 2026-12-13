"""0006(pref_summary)の権限と件数の試験(DB を使う)。TST-PREF-15・16。詳細設計 7.6。"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from dbroles import OUTSIDER, USER_A, USER_B, add_item, error_as, run_as, seed_users


@pytest.fixture
def pref_db(db_urls: tuple[str, str], admin_sql: Any) -> str:
    """保存と記録を、期間の中・外、許可ユーザー・外の人に分けて入れる。"""
    seed_users(admin_sql)
    add_item(admin_sql, "2026-12-01-01", "work", ["MCP", "Claude"])
    add_item(admin_sql, "2026-12-01-02", "work", ["MCP"])
    add_item(admin_sql, "2026-12-01-03", "agent", ["MCP", "solo"])
    add_item(admin_sql, "2026-12-01-04", "agent", ["old"])
    ins_s = "insert into public.user_saves (owner_id, item_id, saved_at) values (%s, %s, now() - %s::interval)"
    admin_sql(ins_s, (USER_A, "2026-12-01-01", "1 day"))
    admin_sql(ins_s, (USER_A, "2026-12-01-02", "2 days"))
    admin_sql(ins_s, (USER_B, "2026-12-01-03", "3 days"))
    admin_sql(ins_s, (USER_A, "2026-12-01-04", "60 days"))   # 期間(30日)の外
    admin_sql(ins_s, (OUTSIDER, "2026-12-01-04", "1 day"))   # 許可ユーザーでない人
    ins_o = ("insert into public.item_opens (owner_id, item_id, opened_on) "
             "values (%s, %s, (now() at time zone 'Asia/Tokyo')::date - %s)")
    for day in (0, 1, 2):
        admin_sql(ins_o, (USER_A, "2026-12-01-01", day))
    admin_sql(ins_o, (USER_A, "2026-12-01-03", 0))
    admin_sql(ins_o, (USER_A, "2026-12-01-04", 40))           # 期間の外
    return db_urls[0]


SUMMARY = "select public.pref_summary(30)"


@pytest.mark.parametrize(("role", "uid"), [
    ("anon", None), ("authenticated", USER_A), ("netacho_sync", None),
])
def test_tst_pref_15_only_feed_role(pref_db: str, role: str, uid: str | None) -> None:
    """TST-PREF-15:netacho_feed のほかは呼べない。"""
    import psycopg
    assert issubclass(error_as(pref_db, role, uid, SUMMARY), psycopg.errors.InsufficientPrivilege)


@pytest.mark.parametrize("days", [6, 91, None])
def test_tst_pref_15_days_range(pref_db: str, days: int | None) -> None:
    """TST-PREF-15:days が 7〜90 の外・null なら例外。"""
    import psycopg
    err = error_as(pref_db, "netacho_feed", None, "select public.pref_summary(%s::integer)", (days,))
    assert issubclass(err, psycopg.errors.RaiseException)


def test_tst_pref_16_counts(pref_db: str) -> None:
    """TST-PREF-16:件数が合い、期間の外・オーナーでない人(知人の B、許可ユーザーでない人)の行は数えない(0009)。tags は 2 以上だけ。"""
    [(result,)] = run_as(pref_db, "netacho_feed", None, SUMMARY)
    assert result["version"] == 1 and result["days"] == 30
    assert result["saved"] == {"genres": {"work": 2}, "tags": {"MCP": 2}}
    assert result["opened"] == {"genres": {"work": 3, "agent": 1}, "tags": {"MCP": 4, "Claude": 3}}
    text = json.dumps(result, ensure_ascii=False)
    # 記事の id・題・利用者の id を含まない
    for leak in ("2026-12-01-0", USER_A, USER_B, OUTSIDER, "old", "solo"):
        assert leak not in text


def test_tst_pref_16_null_and_empty_tags(pref_db: str, admin_sql: Any) -> None:
    """TST-PREF-16:null・空のタグは数えない(関数が止まらない)。"""
    admin_sql("insert into public.items (id, date, title, genre, tags) values "
              "('2026-12-03-01', '2026-12-03', 't', 'work', array[null, '', 'MCP']::text[])")
    admin_sql("insert into public.user_saves (owner_id, item_id) values (%s, '2026-12-03-01')", (USER_A,))
    [(result,)] = run_as(pref_db, "netacho_feed", None, SUMMARY)
    assert result["saved"]["tags"] == {"MCP": 3}


def test_tst_pref_16_tags_limit(pref_db: str, admin_sql: Any) -> None:
    """TST-PREF-16:tags は 30 個まで。"""
    tags = [f"t{i:02d}" for i in range(40)]
    add_item(admin_sql, "2026-12-02-01", "work", tags)
    add_item(admin_sql, "2026-12-02-02", "work", tags)
    ins = "insert into public.user_saves (owner_id, item_id) values (%s, %s)"
    admin_sql(ins, (USER_A, "2026-12-02-01"))
    admin_sql(ins, (USER_A, "2026-12-02-02"))
    [(result,)] = run_as(pref_db, "netacho_feed", None, SUMMARY)
    assert len(result["saved"]["tags"]) == 30


def test_0006_twice_fails(pref_db: str) -> None:
    import psycopg
    body = (Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "0006_pref_summary.sql").read_text(encoding="utf-8")
    with psycopg.connect(pref_db, autocommit=True) as c:
        with pytest.raises(psycopg.errors.RaiseException):
            c.execute(body)
