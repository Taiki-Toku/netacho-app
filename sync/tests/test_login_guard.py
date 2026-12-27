"""0010 の適用条件、オーナーの2段階認証、招待アカウントの更新を確かめる。"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from dbroles import USER_A, USER_B, add_item, seed_users
from test_invites import ITEM, NEW_1, call, owner_invite, signup
from test_require_aal2 import READS, counts

MIGRATION = Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "0010_login_guard.sql"
SCRIPT = MIGRATION.read_text(encoding="utf-8")
FLAG = "select mfa_required from public.app_users where is_owner"
FACTOR = "insert into auth.mfa_factors (id, user_id, status) values (gen_random_uuid(), %s, %s)"


@pytest.fixture
def login_db(db_urls: tuple[str, str], admin_sql: Any) -> str:
    seed_users(admin_sql)
    admin_sql("delete from public.invites")
    return db_urls[0]


@pytest.fixture
def migration_db(login_db: str) -> Iterator[Any]:
    """0010 の再現に使う DDL とデータは、試験ごとにまとめて戻す。"""
    import psycopg
    with psycopg.connect(login_db) as c:
        with c.transaction(force_rollback=True):
            c.execute("drop trigger nodal_login_before_update on auth.users")
            c.execute("drop function public.on_auth_user_before_update()")
            c.execute("delete from public.schema_migrations where version = '0010'")
            c.execute("update public.app_users set mfa_required = false where is_owner")
            c.execute("update auth.users set email = 'b@nodal.invalid' where id = %s", (USER_B,))
            yield c


def transaction_body(script: str) -> str:
    prefix, body = script.split("\nbegin;\n")
    body, suffix = body.split("\ncommit;\n")
    assert all(not line.strip() or line.startswith("--") for line in (prefix + "\n" + suffix).splitlines())
    assert body.strip()
    return body


def apply_guard(c: Any, script: str = SCRIPT) -> None:
    # 外側のトランザクションを保ち、失敗時はセーブポイントまで戻して結果を検査する。
    with c.transaction():
        c.execute(transaction_body(script))


def assert_guard_absent(c: Any) -> None:
    assert c.execute("""
        select not exists (select 1 from pg_catalog.pg_trigger
                           where tgrelid = 'auth.users'::regclass and tgname = 'nodal_login_before_update'),
               to_regprocedure('public.on_auth_user_before_update()') is null,
               not exists (select 1 from public.schema_migrations where version = '0010')
    """).fetchone() == (True, True, True)


def test_owner_verified(migration_db: Any) -> None:
    c = migration_db
    c.execute(FACTOR, (USER_A, "verified"))
    apply_guard(c)
    assert c.execute(FLAG).fetchall() == [(True,)]
    assert c.execute("select mfa_required from public.app_users where not is_owner").fetchall() == [(False,)]
    assert c.execute("select version from public.schema_migrations where version = '0010'").fetchone() == ("0010",)


@pytest.mark.parametrize("factor", [None, (USER_A, "unverified"), (USER_B, "verified")])
def test_requires_owner_verification(migration_db: Any, factor: tuple[str, str] | None) -> None:
    import psycopg
    c = migration_db
    if factor:
        c.execute(FACTOR, factor)
    with pytest.raises(psycopg.errors.RaiseException, match="オーナー本人"):
        apply_guard(c)
    assert c.execute(FLAG).fetchall() == [(False,)]
    assert c.execute("select version from public.schema_migrations where version = '0010'").fetchall() == []


@pytest.mark.parametrize("change", ["email = 'b@example.invalid'", "email = null",
                                    "email_change = 'new@example.invalid'"])
def test_invalid_invitee(migration_db: Any, change: str) -> None:
    import psycopg
    c = migration_db
    c.execute(FACTOR, (USER_A, "verified"))
    c.execute(f"update auth.users set {change} where id = %s", (USER_B,))
    with pytest.raises(psycopg.errors.RaiseException) as exc:
        apply_guard(c)
    assert exc.value.diag.message_primary == "0010 の前提に合わない招待アカウントがあります"
    assert c.execute(FLAG).fetchall() == [(False,)]
    assert c.execute("select version from public.schema_migrations where version = '0010'").fetchall() == []


def test_empty_app_users(migration_db: Any) -> None:
    c = migration_db
    c.execute("delete from public.app_users")
    apply_guard(c)
    assert c.execute("select version from public.schema_migrations where version = '0010'").fetchall() == [("0010",)]


def test_members_without_owner(migration_db: Any) -> None:
    import psycopg
    c = migration_db
    c.execute("delete from public.app_users where is_owner")
    with pytest.raises(psycopg.errors.RaiseException, match="オーナーの行が必要"):
        apply_guard(c)
    assert_guard_absent(c)
    assert c.execute("select mfa_required from public.app_users").fetchall() == [(False,)]


def test_auth_update_lock(login_db: str) -> None:
    import psycopg
    # DROP TRIGGER のロックと競合させず、適用順の確認に必要な記録だけを一時的に外す。
    with psycopg.connect(login_db) as writer, psycopg.connect(login_db) as c:
        with writer.transaction(force_rollback=True), c.transaction(force_rollback=True):
            writer.execute("set local statement_timeout = '3s'")
            c.execute("set local statement_timeout = '3s'")
            c.execute("set local lock_timeout = '0'")
            assert writer.execute("update auth.users set email = email where id = %s", (USER_B,)).rowcount == 1
            assert c.execute("delete from public.schema_migrations where version = '0010'").rowcount == 1
            script = SCRIPT.replace("\nset local lock_timeout = '5s';", "\nset local lock_timeout = '150ms';", 1)
            with pytest.raises(psycopg.errors.LockNotAvailable):
                apply_guard(c, script)
            assert c.execute("select version from public.schema_migrations where version = '0010'").fetchall() == []


def commented_sql(first: str, last: str) -> str:
    lines = SCRIPT.splitlines()
    start = lines.index("-- " + first)
    end = lines.index("-- " + last, start)
    block = lines[start:end + 1]
    assert all(line.startswith("-- ") for line in block)
    return "\n".join(line.removeprefix("-- ") for line in block)


def restore_body(c: Any) -> str:
    query = commented_sql("select format($f$do $r$ begin", "from public.app_users where is_owner;")
    [(restore_sql,)] = c.execute(query).fetchall()
    normal = commented_sql("begin;", "commit;")
    body = transaction_body("\n" + normal + "\n")
    before, after = body.split("\nここに restore_sql を挿入\n")
    return "\n".join((before, restore_sql, after))


@pytest.mark.parametrize("original", [False, True])
def test_restore_guard(migration_db: Any, original: bool) -> None:
    c = migration_db
    c.execute("update public.app_users set mfa_required = %s where is_owner", (original,))
    restore = restore_body(c)
    c.execute(FACTOR, (USER_A, "verified"))
    apply_guard(c)
    assert c.execute(FLAG).fetchall() == [(True,)]
    with c.transaction():
        c.execute(restore)
    assert_guard_absent(c)
    assert c.execute(FLAG).fetchall() == [(original,)]


def test_restore_missing_owner(migration_db: Any) -> None:
    import psycopg
    c = migration_db
    restore = restore_body(c)
    c.execute(FACTOR, (USER_A, "verified"))
    apply_guard(c)
    c.execute("delete from public.app_users where is_owner")
    with pytest.raises(psycopg.errors.RaiseException, match="復元するオーナーの行がありません"):
        with c.transaction():
            c.execute(restore)


def test_requires_0009(migration_db: Any) -> None:
    import psycopg
    migration_db.execute("delete from public.schema_migrations where version = '0009'")
    with pytest.raises(psycopg.errors.RaiseException, match="0009"):
        apply_guard(migration_db)


def test_twice_fails(login_db: str) -> None:
    import psycopg
    with psycopg.connect(login_db, autocommit=True) as c:
        with pytest.raises(psycopg.errors.RaiseException, match="0010 は適用済み"):
            c.execute(SCRIPT)


def test_owner_requires_aal2(login_db: str, admin_sql: Any) -> None:
    # 要素の有無と独立に mfa_required を検査する。対象の全表に読める行を用意する。
    add_item(admin_sql, ITEM)
    admin_sql("insert into public.feed_entries (id, source_id, kind, title, lang) "
              "values (repeat('a', 32), 'sample', 'release', 'sample', 'en')")
    for table in ("user_saves", "item_opens", "item_feedback"):
        admin_sql(f"insert into public.{table} (owner_id, item_id) values (%s, %s)", (USER_A, ITEM))
    assert counts(login_db, USER_A, "aal1") == [0] * len(READS)
    assert all(n > 0 for n in counts(login_db, USER_A, "aal2"))


@pytest.fixture
def member_db(login_db: str) -> str:
    signup(login_db, NEW_1, "member@nodal.invalid", {"invite_code": owner_invite(login_db)})
    return login_db


@pytest.mark.parametrize("change", ["email = 'new@example.invalid'", "email = null",
                                    "email_change = 'new@example.invalid'"])
def test_member_email_fixed(member_db: str, change: str) -> None:
    import psycopg
    with pytest.raises(psycopg.errors.InsufficientPrivilege, match="招待アカウント"):
        call(member_db, "supabase_auth_admin", None, "",
             f"update auth.users set {change} where id = %s", (NEW_1,))


def test_member_updates(member_db: str) -> None:
    for change in ("email = email", "email_change = ''", "encrypted_password = gen_random_uuid()::text",
                   """raw_user_meta_data = '{"display_name":"sample"}'::jsonb"""):
        assert call(member_db, "supabase_auth_admin", None, "",
                    f"update auth.users set {change} where id = %s", (NEW_1,)) == [(1,)]


def test_owner_email(login_db: str, admin_sql: Any) -> None:
    admin_sql("update auth.users set email = 'owner@nodal.invalid' where id = %s", (USER_A,))
    assert call(login_db, "supabase_auth_admin", None, "",
                "update auth.users set email = 'owner@example.invalid' where id = %s returning email",
                (USER_A,)) == [("owner@example.invalid",)]


def test_postgres_email(member_db: str) -> None:
    assert call(member_db, "postgres", None, "",
                "update auth.users set email = 'new@example.invalid' where id = %s returning email",
                (NEW_1,)) == [("new@example.invalid",)]


def test_remove_member(member_db: str, admin_sql: Any) -> None:
    assert call(member_db, "authenticated", USER_A, "aal2",
                "select public.remove_member(%s)", (NEW_1,), commit=True) == [(True,)]
    assert admin_sql("select id from auth.users where id = %s", (NEW_1,)) == []
    assert admin_sql("select user_id from public.app_users where user_id = %s", (NEW_1,)) == []


PERMISSIONS = """
    select rolname, has_function_privilege(rolname, 'public.on_auth_user_before_update()', 'EXECUTE')
    from pg_catalog.pg_roles where rolname in ('anon', 'authenticated', 'service_role')
    order by rolname
"""
NO_EXECUTE = [("anon", False), ("authenticated", False), ("service_role", False)]


def test_trigger_permissions(admin_sql: Any) -> None:
    assert admin_sql(PERMISSIONS) == NO_EXECUTE


def test_replace_trigger_function(member_db: str) -> None:
    import psycopg
    # 戻し方のコメントにある SQL 自体を試し、関数とデータの変更をまとめて戻す。
    replacement = commented_sql("create or replace function public.on_auth_user_before_update()", "$$;")
    with psycopg.connect(member_db) as c:
        with c.transaction(force_rollback=True):
            c.execute(replacement)
            assert c.execute(PERMISSIONS).fetchall() == NO_EXECUTE
            assert c.execute("select version from public.schema_migrations where version = '0010'").fetchone() == ("0010",)
            c.execute("set local role supabase_auth_admin")
            assert c.execute("update auth.users set email = 'new@example.invalid' where id = %s returning email",
                             (NEW_1,)).fetchone() == ("new@example.invalid",)
