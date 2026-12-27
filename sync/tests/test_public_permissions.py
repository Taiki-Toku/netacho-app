"""全マイグレーション適用後の public の表と実効権限(ビューと外部表も数える。関数の権限と RLS の条件は別の試験)。"""

from typing import Any


ROLES = ("anon", "authenticated", "netacho_sync", "netacho_feed")
# 各列は ROLES 順。S/I/U/D は SELECT/INSERT/UPDATE/DELETE、括弧内は許可列。
EXPECTED = {
    "app_users":            ("", "S",           "",    ""),
    "feed_entries":         ("", "S",           "S",   "SIU"),
    "feed_source_state":    ("", "",            "",    "SIU"),
    "feed_translate_usage": ("", "",            "",    "SIU"),
    "genres":               ("", "S",           "S",   ""),
    "invites":              ("", "",            "",    ""),
    "item_feedback":        ("", "S",           "",    ""),
    "item_opens":           ("", "SI(item_id)D", "",   ""),
    "items":                ("", "S",           "SIU", ""),
    "schema_migrations":    ("", "",            "",    ""),
    "sync_state":           ("", "",            "SIU", ""),
    "user_saves":           ("", "SID",         "",    ""),
}


def test_public_rls(admin_sql: Any) -> None:
    disabled = admin_sql("""
        select relname from pg_class
        where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
          and not relrowsecurity
    """)
    assert disabled == []


def test_public_permissions(admin_sql: Any) -> None:
    rows = admin_sql("""
        select c.relname, r.role_name, op.priv,
               has_table_privilege(r.role_name, c.oid, op.priv),
               case when op.priv <> 'DELETE' then array(
                   select a.attname::text from pg_attribute a
                   where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                     and has_column_privilege(r.role_name, c.oid, a.attnum, op.priv)
                   order by a.attname
               ) end
        from pg_class c
        cross join unnest(%s::name[]) as r(role_name)
        cross join unnest(array['SELECT','INSERT','UPDATE','DELETE'])
            with ordinality as op(priv, pos)
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
        order by c.relname, r.role_name, op.pos
    """, (list(ROLES),))
    actual: dict[str, dict[str, str]] = {}
    for table, role, privilege, whole_table, columns in rows:
        grants = actual.setdefault(table, dict.fromkeys(ROLES, ""))
        if whole_table:
            grants[role] += privilege[0]
        elif columns:
            grants[role] += f"{privilege[0]}({','.join(columns)})"
    assert actual == {
        table: dict(zip(ROLES, grants, strict=True))
        for table, grants in EXPECTED.items()
    }


def test_public_no_extra_table_privileges(admin_sql: Any) -> None:
    """アプリと同期のロールに、読み書きのほかの権限(TRUNCATE など)が無い。"""
    extra = admin_sql("""
        select c.relname, r.role_name, op.priv
        from pg_class c
        cross join unnest(%s::name[]) as r(role_name)
        cross join unnest(array['TRUNCATE','REFERENCES','TRIGGER']) as op(priv)
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
          and has_table_privilege(r.role_name, c.oid, op.priv)
        order by 1, 2, 3
    """, (list(ROLES),))
    assert extra == []
