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


def apply_guard(c: Any) -> None:
    # 外側のトランザクションを保ち、失敗時はセーブポイントまで戻して結果を検査する。
    _, begin, rest = SCRIPT.partition("\nbegin;\n")
    body, commit, _ = rest.partition("\ncommit;\n")
    assert begin and commit
    with c.transaction():
        c.execute(body)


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


def test_without_owner(migration_db: Any) -> None:
    c = migration_db
    c.execute("delete from public.app_users where is_owner")
    apply_guard(c)
    assert c.execute("select mfa_required from public.app_users").fetchall() == [(False,)]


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
    start = SCRIPT.index("-- create or replace function public.on_auth_user_before_update()")
    end = SCRIPT.index("-- $$;", start) + len("-- $$;")
    replacement = "\n".join(line.removeprefix("-- ") for line in SCRIPT[start:end].splitlines())
    with psycopg.connect(member_db) as c:
        with c.transaction(force_rollback=True):
            c.execute(replacement)
            assert c.execute(PERMISSIONS).fetchall() == NO_EXECUTE
            assert c.execute("select version from public.schema_migrations where version = '0010'").fetchone() == ("0010",)
            c.execute("set local role supabase_auth_admin")
            assert c.execute("update auth.users set email = 'new@example.invalid' where id = %s returning email",
                             (NEW_1,)).fetchone() == ("new@example.invalid",)
