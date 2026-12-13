"""0008・0009(保存のバックアップ用の読み出し)と feed-backup の saves.jsonl の試験(DB を使う)。運用設計の案 8.2。値はすべて架空。"""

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
    """b:app_users の利用者の行だけ、列は owner_id・item_id・saved_at(0009 で owner_id を足した)、利用者・item_id の順。"""
    import uuid
    rows = run_as(saves_db, "netacho_feed", None, CALL)
    assert [(str(r[0]), r[1]) for r in rows] == [
        (USER_A, "2026-12-01-01"), (USER_A, "2026-12-01-02"), (USER_B, "2026-12-01-03")]
    assert all(len(r) == 3 and isinstance(r[0], uuid.UUID) for r in rows)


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
    """0009 後の feed-backup が saves.jsonl に owner_id・item_id・saved_at を書く。app_users にいない人は書かない。2回目も同じバイト列。"""
    from nodal_sync import feedbackup
    c = _feed_conn(saves_db)
    try:
        res = feedbackup.backup(c, str(tmp_path))
        first = (tmp_path / "saves.jsonl").read_bytes()
        feedbackup.backup(c, str(tmp_path))
    finally:
        c.close()
    assert res.saves == 3
    text = first.decode()
    lines = [json.loads(x) for x in text.splitlines()]
    assert all(list(x) == ["owner_id", "item_id", "saved_at"] for x in lines)
    assert {x["owner_id"] for x in lines} == {USER_A, USER_B}
    assert {"owner_id": USER_A, "item_id": "2026-12-01-01", "saved_at": "2026-12-02T02:00:00.000000Z"} in lines
    assert OUTSIDER not in text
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


MIGRATION_0009 = MIGRATION_0008.with_name("0009_invites.sql")
SHAPE_0008 = MIGRATION_0008.read_text().split("create function", 1)[1].split("insert into public.schema_migrations", 1)[0]
SHAPE_0009 = MIGRATION_0009.read_text().split("drop function public.backup_user_saves();", 1)[1].split("-- ----", 1)[0]


def test_backup_with_0008_shape_writes_no_owner_id(saves_db: str, tmp_path: Path) -> None:
    """0009 を流す前の本番の形(item_id, saved_at)でも動き、owner_id は書かない。試験の後は 0009 の形に戻す。"""
    import psycopg
    from nodal_sync import feedbackup
    with psycopg.connect(saves_db) as admin:
        admin.execute("drop function public.backup_user_saves(); create function" + SHAPE_0008)
        admin.commit()
        try:
            c = _feed_conn(saves_db)
            try:
                res = feedbackup.backup(c, str(tmp_path))
            finally:
                c.close()
        finally:
            admin.rollback()
            admin.execute("drop function public.backup_user_saves();" + SHAPE_0009)
            admin.commit()
    assert res.saves == 3
    text = (tmp_path / "saves.jsonl").read_text()
    lines = [json.loads(x) for x in text.splitlines()]
    assert lines[0] == {"item_id": "2026-12-01-01", "saved_at": "2026-12-02T02:00:00.000000Z"}
    assert all(set(x) == {"item_id", "saved_at"} for x in lines)
    for uid in (USER_A, USER_B, OUTSIDER):
        assert uid not in text
