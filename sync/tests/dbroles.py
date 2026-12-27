"""DB の試験の共通:ロール(と JWT の sub)を切り替えて SQL を流す。変更は残さない(rollback)。"""

from __future__ import annotations

from typing import Any

import pytest

USER_A = "00000000-0000-4000-8000-00000000000a"
USER_B = "00000000-0000-4000-8000-00000000000b"
OUTSIDER = "00000000-0000-4000-8000-00000000000c"  # auth.users にはいるが app_users にいない


def seed_users(admin_sql: Any) -> None:
    """利用者3人(A・B は許可ユーザー、A がオーナー)を用意する。保存・記録は先に消す(外部キーが restrict のため)。"""
    admin_sql("delete from public.user_saves")
    admin_sql("delete from public.item_opens")
    admin_sql("delete from public.app_users")
    admin_sql("delete from auth.users")
    admin_sql("insert into auth.users (id) values (%s), (%s), (%s)", (USER_A, USER_B, OUTSIDER))
    admin_sql("insert into public.app_users (user_id) values (%s), (%s)", (USER_A, USER_B))
    # A は mfa_required を有効にしたオーナー、B は招待で入った知人にあたる。
    admin_sql("update public.app_users set is_owner = true, mfa_required = true where user_id = %s", (USER_A,))


def add_item(admin_sql: Any, item_id: str, genre: str = "work", tags: list[str] | None = None) -> None:
    admin_sql("insert into public.items (id, date, title, genre, tags) values (%s, %s, 't', %s, %s)",
              (item_id, item_id[:10], genre, tags or []))


def run_as(admin_url: str, role: str, uid: str | None, query: str,
           params: tuple[Any, ...] | None = None) -> list[tuple[Any, ...]]:
    """指定ロールで実行する。USER_A の authenticated にだけ aal2 を付ける。"""
    import psycopg
    from psycopg import sql
    with psycopg.connect(admin_url) as c:
        try:
            if uid is not None:
                c.execute("select set_config('request.jwt.claim.sub', %s, true)", (uid,))
                if uid == USER_A and role == "authenticated":
                    c.execute("""set local request.jwt.claims = '{"aal":"aal2"}'""")
            c.execute(sql.SQL("set local role {}").format(sql.Identifier(role)))
            cur = c.execute(query, params)
            return cur.fetchall() if cur.description else [(cur.rowcount,)]
        finally:
            c.rollback()


def error_as(admin_url: str, role: str, uid: str | None, query: str,
             params: tuple[Any, ...] | None = None) -> type:
    import psycopg
    try:
        run_as(admin_url, role, uid, query, params)
    except psycopg.Error as e:
        return type(e)
    pytest.fail(f"{role} で失敗しなかった")
