"""0009(知人の招待・オーナーの印)の試験(DB を使う)。設計:docs/design-review/2026-12-13-invite.md。値はすべて架空。"""

from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

import pytest

from dbroles import OUTSIDER, USER_A, USER_B, add_item, seed_users

MIGRATION_0009 = Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "0009_invites.sql"
ITEM = "2026-12-01-01"
NEW_1 = "00000000-0000-4000-8000-0000000000d1"
NEW_2 = "00000000-0000-4000-8000-0000000000d2"


@pytest.fixture
def inv_db(db_urls: tuple[str, str], admin_sql: Any) -> str:
    """A(オーナー)・B(知人)・OUTSIDER、記事1本。招待は空。"""
    admin_sql("delete from public.invites")
    seed_users(admin_sql)
    admin_sql("delete from auth.mfa_factors")
    add_item(admin_sql, ITEM)
    return db_urls[0]


def call(admin_url: str, role: str, uid: str | None, aal: str, query: str,
         params: tuple[Any, ...] | None = None, commit: bool = False) -> list[tuple[Any, ...]]:
    """ロールと JWT(sub・aal)を入れて流す。commit=False なら変更を残さない。"""
    import psycopg
    from psycopg import sql
    with psycopg.connect(admin_url) as c:
        try:
            if uid is not None:
                c.execute("select set_config('request.jwt.claim.sub', %s, true)", (uid,))
                c.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps({"sub": uid, "aal": aal}),))
            c.execute(sql.SQL("set local role {}").format(sql.Identifier(role)))
            cur = c.execute(query, params)
            rows = cur.fetchall() if cur.description else [(cur.rowcount,)]
            if commit:
                c.commit()
            return rows
        finally:
            c.rollback()


def owner_invite(url: str, note: str = "") -> str:
    [(code,)] = call(url, "authenticated", USER_A, "aal2", "select public.create_invite(%s)", (note,), commit=True)
    return str(code)


def signup(url: str, uid: str, email: str, meta: dict[str, Any] | None) -> None:
    """Auth(supabase_auth_admin)からの登録を真似る。"""
    call(url, "supabase_auth_admin", None, "",
         "insert into auth.users (id, email, raw_user_meta_data) values (%s, %s, %s::jsonb)",
         (uid, email, json.dumps(meta) if meta is not None else None), commit=True)


def test_a_only_owner_with_aal2(inv_db: str) -> None:
    """a:オーナーかつ aal2 だけが招待の関数を使える。aal1 のオーナー・知人・anon は不可。"""
    import psycopg
    for role, uid, aal in [("authenticated", USER_A, "aal1"), ("authenticated", USER_B, "aal2"),
                           ("authenticated", OUTSIDER, "aal2")]:
        for q in ("select public.create_invite('x')", "select * from public.list_invites()",
                  "select public.revoke_invite(gen_random_uuid())", "select * from public.list_members()",
                  "select public.remove_member(%s)"):
            params = (USER_B,) if "%s" in q else None
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                call(inv_db, role, uid, aal, q, params)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        call(inv_db, "anon", None, "", "select public.create_invite('x')")
    code = owner_invite(inv_db, "山田さん")
    assert len(code) == 64 and all(ch in "0123456789abcdef" for ch in code)
    rows = call(inv_db, "authenticated", USER_A, "aal2", "select note, status from public.list_invites()")
    assert rows == [("山田さん", "unused")]


def test_b_c_signup_once(inv_db: str, admin_sql: Any) -> None:
    """b・c:コードは1回だけ。登録すると app_users に mfa_required で入り、metadata は display_name だけ。"""
    import psycopg
    code = owner_invite(inv_db)
    signup(inv_db, NEW_1, "taro_1@nodal.invalid", {"invite_code": code, "extra": "x"})
    assert admin_sql("select is_owner, mfa_required from public.app_users where user_id = %s", (NEW_1,)) == [(False, True)]
    assert admin_sql("select raw_user_meta_data from auth.users where id = %s", (NEW_1,)) == [({"display_name": "taro_1"},)]
    assert admin_sql("select account, used_by from public.invites") == [("taro_1", uuid.UUID(NEW_1))]
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        signup(inv_db, NEW_2, "jiro@nodal.invalid", {"invite_code": code})
    members = call(inv_db, "authenticated", USER_A, "aal2", "select account, is_owner from public.list_members()")
    assert ("taro_1", False) in members and members[0][1] is True


@pytest.mark.parametrize(("email", "meta", "err"), [
    ("jiro@nodal.invalid", None, "InsufficientPrivilege"),
    ("jiro@nodal.invalid", {"invite_code": "0" * 64}, "InsufficientPrivilege"),
    ("jiro@nodal.invalid", {"invite_code": "not-a-code"}, "InsufficientPrivilege"),
    ("jiro@example.com", {"invite_code": "CODE"}, "InvalidParameterValue"),
    ("JIRO@nodal.invalid", {"invite_code": "CODE"}, "InvalidParameterValue"),
    ("ab@nodal.invalid", {"invite_code": "CODE"}, "InvalidParameterValue"),
])
def test_b_rejects(inv_db: str, admin_sql: Any, email: str, meta: dict[str, Any] | None, err: str) -> None:
    """b:コード無し・違うコード・形の違うコード・メールアドレスの形の違いは登録ごと失敗し、招待は未使用のまま。"""
    import psycopg
    code = owner_invite(inv_db)
    if meta is not None and meta.get("invite_code") == "CODE":
        meta = {"invite_code": code}
    with pytest.raises(getattr(psycopg.errors, err)):
        signup(inv_db, NEW_2, email, meta)
    assert admin_sql("select count(*) from auth.users where id = %s", (NEW_2,)) == [(0,)]
    assert admin_sql("select count(*) from public.invites where used_at is null") == [(1,)]


def test_b_expired_and_revoked(inv_db: str, admin_sql: Any) -> None:
    """b:期限切れ・取り消しのコードは使えない。取り消しは未使用のものだけ。"""
    import psycopg
    old = owner_invite(inv_db)
    admin_sql("update public.invites set expires_at = now() - interval '1 second'")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        signup(inv_db, NEW_1, "taro@nodal.invalid", {"invite_code": old})
    code = owner_invite(inv_db)
    [(inv_id,)] = admin_sql("select id from public.invites where expires_at > now()")
    assert call(inv_db, "authenticated", USER_A, "aal2", "select public.revoke_invite(%s)", (inv_id,), commit=True) == [(True,)]
    assert call(inv_db, "authenticated", USER_A, "aal2", "select public.revoke_invite(%s)", (inv_id,)) == [(False,)]
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        signup(inv_db, NEW_1, "taro@nodal.invalid", {"invite_code": code})
    statuses = sorted(r[0] for r in call(inv_db, "authenticated", USER_A, "aal2", "select status from public.list_invites()"))
    assert statuses == ["expired", "revoked"]


def test_limits(inv_db: str) -> None:
    """未使用の招待は5枚まで。"""
    import psycopg
    for _ in range(5):
        owner_invite(inv_db)
    with pytest.raises(psycopg.errors.RaiseException):
        owner_invite(inv_db)


def fill_members(admin_sql: Any, total: int) -> None:
    """app_users を total 人にする(A・B の2人に、架空の利用者を足す)。"""
    for n in range(total - 2):
        uid = f"00000000-0000-4000-8000-0000000001{n:02d}"
        admin_sql("insert into auth.users (id) values (%s)", (uid,))
        admin_sql("insert into public.app_users (user_id, mfa_required) values (%s, true)", (uid,))


def test_member_limit(inv_db: str, admin_sql: Any) -> None:
    """利用者は 10 人まで。10 人目は登録でき、その後は招待を作ることも、前に作った招待で登録することもできない。"""
    import psycopg
    fill_members(admin_sql, 9)
    first, second = owner_invite(inv_db), owner_invite(inv_db)
    signup(inv_db, NEW_1, "taro@nodal.invalid", {"invite_code": first})
    assert admin_sql("select count(*) from public.app_users") == [(10,)]
    with pytest.raises(psycopg.errors.RaiseException, match="10人まで"):
        owner_invite(inv_db)
    with pytest.raises(psycopg.errors.InsufficientPrivilege, match="10人まで"):
        signup(inv_db, NEW_2, "jiro@nodal.invalid", {"invite_code": second})
    assert admin_sql("select count(*) from public.app_users") == [(10,)]
    # 失敗した登録は、招待を使用済みにしない
    assert admin_sql("select count(*) from public.invites where used_at is null") == [(1,)]


def test_member_limit_concurrent(inv_db: str, admin_sql: Any) -> None:
    """残り1人のとき、別々のコードで同時に登録しても 10 人を越えない(2人目は1人目が終わるまで待ち、断られる)。"""
    import psycopg
    fill_members(admin_sql, 9)
    first, second = owner_invite(inv_db), owner_invite(inv_db)
    insert = "insert into auth.users (id, email, raw_user_meta_data) values (%s, %s, %s::jsonb)"
    with psycopg.connect(inv_db) as one, psycopg.connect(inv_db) as two:
        for c in (one, two):
            c.execute("set local role supabase_auth_admin")
        one.execute(insert, (NEW_1, "taro@nodal.invalid", json.dumps({"invite_code": first})))
        # 1人目が確定するまで、2人目は人数を数えるところへ進めない
        two.execute("set local lock_timeout = '300ms'")
        with pytest.raises(psycopg.errors.LockNotAvailable):
            two.execute(insert, (NEW_2, "jiro@nodal.invalid", json.dumps({"invite_code": second})))
        two.rollback()
        one.commit()
    with pytest.raises(psycopg.errors.InsufficientPrivilege, match="10人まで"):
        signup(inv_db, NEW_2, "jiro@nodal.invalid", {"invite_code": second})
    assert admin_sql("select count(*) from public.app_users") == [(10,)]


def test_d_mfa_required_needs_aal2(inv_db: str) -> None:
    """d:招待で入った人は aal1 では記事が 0 行、aal2 で読める。"""
    code = owner_invite(inv_db)
    signup(inv_db, NEW_1, "taro@nodal.invalid", {"invite_code": code})
    assert call(inv_db, "authenticated", NEW_1, "aal1", "select count(*) from public.items") == [(0,)]
    assert call(inv_db, "authenticated", NEW_1, "aal2", "select count(*) from public.items") == [(1,)]
    # 自分の app_users の行(is_owner・mfa_required)は aal1 でも読める(画面が登録を促すため)
    assert call(inv_db, "authenticated", NEW_1, "aal1",
                "select is_owner, mfa_required from public.app_users") == [(False, True)]


def test_remove_member(inv_db: str, admin_sql: Any) -> None:
    """外すとアカウントごと消え、保存も消える。オーナーは外せない。招待の記録は残る。"""
    code = owner_invite(inv_db)
    signup(inv_db, NEW_1, "taro@nodal.invalid", {"invite_code": code})
    admin_sql("insert into public.user_saves (owner_id, item_id) values (%s, %s)", (NEW_1, ITEM))
    assert call(inv_db, "authenticated", USER_A, "aal2", "select public.remove_member(%s)", (USER_A,)) == [(False,)]
    assert call(inv_db, "authenticated", USER_A, "aal2", "select public.remove_member(%s)", (NEW_1,), commit=True) == [(True,)]
    assert admin_sql("select count(*) from auth.users where id = %s", (NEW_1,)) == [(0,)]
    assert admin_sql("select count(*) from public.user_saves where owner_id = %s", (NEW_1,)) == [(0,)]
    assert admin_sql("select account from public.invites") == [("taro",)]


def test_e_postgres_insert_passes(inv_db: str, admin_sql: Any) -> None:
    """e:postgres(SQL エディタ)からの insert は素通り。app_users には入らない。"""
    admin_sql("insert into auth.users (id) values (%s)", (NEW_2,))
    assert admin_sql("select count(*) from public.app_users where user_id = %s", (NEW_2,)) == [(0,)]


def test_f_invites_table_hidden(inv_db: str) -> None:
    """f:招待の表は authenticated(オーナーでも)・anon から直接読めない。"""
    import psycopg
    owner_invite(inv_db)
    for role, uid in [("authenticated", USER_A), ("anon", None)]:
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            call(inv_db, role, uid, "aal2", "select * from public.invites")
    # 内部の関数は authenticated から呼べない
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        call(inv_db, "authenticated", USER_A, "aal2", "select public.invite_consume(gen_random_uuid(), 'a@b', 'c')")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        call(inv_db, "authenticated", USER_A, "aal2", "select public.invite_join(%s)", (USER_A,))


def test_h_twice_fails(inv_db: str) -> None:
    """h:0009 を2回流すと、2回目は失敗する。"""
    import psycopg
    with psycopg.connect(inv_db) as c:
        with pytest.raises(psycopg.errors.RaiseException):
            c.execute(MIGRATION_0009.read_text())


def test_e_other_roles_fail_closed(inv_db: str, admin_sql: Any) -> None:
    """e:postgres・supabase_auth_admin 以外のロールの insert は、コードがあっても失敗する(開かない側に倒す)。"""
    import psycopg
    code = owner_invite(inv_db)
    admin_sql("grant insert on auth.users to netacho_sync")
    try:
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            call(inv_db, "netacho_sync", None, "",
                 "insert into auth.users (id, email, raw_user_meta_data) values (%s, %s, %s::jsonb)",
                 (NEW_1, "taro@nodal.invalid", json.dumps({"invite_code": code})), commit=True)
    finally:
        admin_sql("revoke insert on auth.users from netacho_sync")
    assert admin_sql("select count(*) from public.invites where used_at is null") == [(1,)]
