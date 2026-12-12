"""0008(保存のバックアップ用の読み出し)と feed-backup の saves.jsonl の試験(DB を使う)。運用設計の案 8.2。値はすべて架空。"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from dbroles import OUTSIDER, USER_A, USER_B, add_item, error_as, run_as, seed_users

MIGRATION_0008 = Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "0008_backup_user_saves.sql"
CALL = "select * from public.backup_user_saves()"


@pytest.fixture
def saves_db(db_urls: tuple[str, str], admin_sql: Any) -> str:
    seed_users(admin_sql)
    for n in (1, 2, 3):
        add_item(admin_sql, f"2026-12-01-0{n}")
    ins = "insert into public.user_saves (owner_id, item_id, saved_at) values (%s, %s, %s::timestamptz)"
    admin_sql(ins, (USER_A, "2026-12-01-02", "2026-12-02T01:00:00Z"))
    admin_sql(ins, (USER_A, "2026-12-01-01", "2026-12-02T02:00:00Z"))
    admin_sql(ins, (USER_B, "2026-12-01-03", "2026-12-02T03:00:00Z"))
    admin_sql(ins, (OUTSIDER, "2026-12-01-03", "2026-12-02T04:00:00Z"))  # app_users にいない人
    return db_urls[0]


@pytest.mark.parametrize(("role", "uid"), [("anon", None), ("authenticated", USER_A), ("netacho_sync", None)])
def test_only_feed_role(saves_db: str, role: str, uid: str | None) -> None:
    """a:netacho_feed のほかは呼べない。"""
    import psycopg
    assert issubclass(error_as(saves_db, role, uid, CALL), psycopg.errors.InsufficientPrivilege)


def test_rows_and_columns(saves_db: str) -> None:
    """b:app_users の利用者の行だけ、列は item_id と saved_at だけ、item_id の順。"""
    rows = run_as(saves_db, "netacho_feed", None, CALL)
    assert [r[0] for r in rows] == ["2026-12-01-01", "2026-12-01-02", "2026-12-01-03"]
    assert all(len(r) == 2 for r in rows)


def test_feed_cannot_read_table(saves_db: str) -> None:
    """c:netacho_feed は user_saves を直接は読めない。"""
    import psycopg
    err = error_as(saves_db, "netacho_feed", None, "select * from public.user_saves")
    assert issubclass(err, psycopg.errors.InsufficientPrivilege)


def test_twice_fails(saves_db: str) -> None:
    """d:0008 を2回流すと、2回目は失敗する。"""
    import psycopg
    with psycopg.connect(saves_db) as c:
        with pytest.raises(psycopg.errors.RaiseException):
            c.execute(MIGRATION_0008.read_text())


def _feed_conn(admin_url: str) -> Any:
    from nodal_sync import feedbackup
    c = feedbackup.connect(admin_url, None)
    c.execute("set role netacho_feed")
    c.commit()
    return c


def test_backup_writes_saves_jsonl(saves_db: str, tmp_path: Path) -> None:
    """feed-backup が saves.jsonl に item_id と saved_at だけを書く。利用者の id は書かない。2回目も同じバイト列。"""
    from nodal_sync import feedbackup
    c = _feed_conn(saves_db)
    try:
        res = feedbackup.backup(c, str(tmp_path))
        first = (tmp_path / "saves.jsonl").read_bytes()
        feedbackup.backup(c, str(tmp_path))
    finally:
        c.close()
    assert res.saves == 3
    lines = [json.loads(x) for x in first.decode().splitlines()]
    assert lines[0] == {"item_id": "2026-12-01-01", "saved_at": "2026-12-02T02:00:00.000000Z"}
    assert all(set(x) == {"item_id", "saved_at"} for x in lines)
    for uid in (USER_A, USER_B, OUTSIDER):
        assert uid not in first.decode()
    assert (tmp_path / "saves.jsonl").read_bytes() == first


def test_backup_without_0008_skips_saves(saves_db: str, tmp_path: Path) -> None:
    """0008 が無い DB(本番に流す前)では、saves.jsonl を書かずに feed の書き出しは続ける。"""
    import psycopg
    from nodal_sync import feedbackup
    (tmp_path / "saves.jsonl").write_bytes(b"old\n")
    with psycopg.connect(saves_db) as admin:
        admin.execute("alter function public.backup_user_saves() rename to backup_user_saves_hidden")
        admin.commit()
        try:
            c = _feed_conn(saves_db)
            try:
                res = feedbackup.backup(c, str(tmp_path))
            finally:
                c.close()
        finally:
            admin.execute("alter function public.backup_user_saves_hidden() rename to backup_user_saves")
            admin.commit()
    assert res.saves is None
    assert (tmp_path / "saves.jsonl").read_bytes() == b"old\n"
    assert (tmp_path / "usage.jsonl").exists()


SHAPE_0009 = """
drop function public.backup_user_saves();
create function public.backup_user_saves()
returns table (owner_id uuid, item_id text, saved_at timestamptz)
language sql stable security definer set search_path = ''
as $$ select s.owner_id, s.item_id, s.saved_at from public.user_saves s
      where exists (select 1 from public.app_users u where u.user_id = s.owner_id) $$;
revoke all on function public.backup_user_saves() from public, anon, authenticated, netacho_sync;
grant execute on function public.backup_user_saves() to netacho_feed;
"""
SHAPE_0008 = MIGRATION_0008.read_text().split("create function", 1)[1].split("insert into public.schema_migrations", 1)[0]


def test_backup_with_0009_shape_writes_owner_id(saves_db: str, tmp_path: Path) -> None:
    """0009 の形(owner_id, item_id, saved_at)なら owner_id も書く。列は owner_id・item_id・saved_at の順。"""
    import psycopg
    from nodal_sync import feedbackup
    with psycopg.connect(saves_db) as admin:
        admin.execute(SHAPE_0009)
        admin.commit()
        try:
            c = _feed_conn(saves_db)
            try:
                res = feedbackup.backup(c, str(tmp_path))
            finally:
                c.close()
            # 0009 の形でも netacho_feed のほかは呼べない
            for role, uid in (("anon", None), ("authenticated", USER_A), ("netacho_sync", None)):
                assert issubclass(error_as(saves_db, role, uid, CALL), psycopg.errors.InsufficientPrivilege)
        finally:
            admin.rollback()
            admin.execute("drop function public.backup_user_saves(); create function" + SHAPE_0008)
            admin.commit()
    assert res.saves == 3
    text = (tmp_path / "saves.jsonl").read_text()
    lines = [json.loads(x) for x in text.splitlines()]
    assert all(list(x) == ["owner_id", "item_id", "saved_at"] for x in lines)
    assert {x["owner_id"] for x in lines} == {USER_A, USER_B}
    assert OUTSIDER not in text
