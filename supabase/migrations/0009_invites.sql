-- NODAL:0009 知人の招待(1人1枚・1回だけ・期限つきの招待コード)と、オーナーの印
-- 状態:v1(2026-12-13)。CI の PostgreSQL 16(Supabase の模擬の土台)で、下の 9章の試験を確かめる(sync/tests/test_invites.py)。
-- 設計:docs/design-review/2026-12-13-invite.md
-- 前提:0001〜0008 を適用済みで、app_users がオーナー1人だけ(試験の空の DB では0人)。全体を1つのトランザクションで流す(途中で失敗したら何も変わらない)。
-- 流した後に Auth の設定で「新規登録」をオン・「確認メール」をオフにする(招待コードの無い登録は、下の 4章のトリガーが止める)。

begin;

-- ---------------------------------------------------------------
-- 0. 二重に流していないこと、利用者がオーナー1人だけであることを確かめる
-- ---------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.schema_migrations where version = '0009') then
    raise exception '0009 は適用済みです';
  end if;
  if (select count(*) from public.app_users) > 1 then
    raise exception '0009 は app_users が1人(オーナー)以下のときだけ流せます';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 1. app_users に印を2つ足す
--    is_owner:招待を作れる人。今いる1人をオーナーにする
--    mfa_required:認証アプリの2段目が済んだセッション(aal2)でなければ何も読めない。招待で入った人は真
-- ---------------------------------------------------------------
alter table public.app_users
  add column is_owner     boolean not null default false,
  add column mfa_required boolean not null default false,
  add column joined_at    timestamptz not null default now();
update public.app_users set is_owner = true;
create unique index app_users_one_owner on public.app_users (is_owner) where is_owner;

-- is_app_user():0007 の条件に「mfa_required なら aal2」を足す(名前・引数・戻り値・権限は 0001 のまま)
create or replace function public.is_app_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.app_users a
    where a.user_id = (select auth.uid())
      and (
        coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
        or (
          not a.mfa_required
          and not exists (
            select 1 from auth.mfa_factors f
            where f.user_id = a.user_id and f.status = 'verified'
          )
        )
      )
  );
$$;
revoke all on function public.is_app_user() from public, anon;
grant execute on function public.is_app_user() to authenticated;

-- オーナーで、かつ aal2 のセッションか(招待の関数の入口で使う)
create function public.is_owner_aal2()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
     and exists (select 1 from public.app_users a where a.user_id = (select auth.uid()) and a.is_owner);
$$;
revoke all on function public.is_owner_aal2() from public, anon;
grant execute on function public.is_owner_aal2() to authenticated;

-- ---------------------------------------------------------------
-- 2. 招待の表。コードそのものは置かず、SHA-256 のハッシュ(16進 64 字)だけを置く
--    画面・API からは直接読めない(権限なし・RLS で 0 行)。読み書きは下の関数だけ
-- ---------------------------------------------------------------
create table public.invites (
  id          uuid primary key default gen_random_uuid(),
  code_hash   text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  note        text not null default '' check (char_length(note) <= 40),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '72 hours',
  used_at     timestamptz,
  used_by     uuid,            -- 外部キーにしない(使う時点では auth.users の行がまだ無い。外した後も記録を残す)
  account     text check (account is null or account ~ '^[a-z0-9_]{3,20}$'),
  revoked_at  timestamptz,
  check ((used_at is null) = (used_by is null) and (used_at is null) = (account is null))
);
revoke all on public.invites from public, anon, authenticated;
alter table public.invites enable row level security;

-- ---------------------------------------------------------------
-- 3. オーナーの関数(どれもオーナーかつ aal2 でなければ例外)
-- ---------------------------------------------------------------
-- 招待を作る。コード(16進 64 字 = 244 ビットの乱数)を1回だけ返す。未使用で期限内の招待は 5 枚まで、利用者は 10 人まで
create function public.create_invite(note text default '')
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  code text;
begin
  if not public.is_owner_aal2() then
    raise exception 'create_invite: オーナーの2段階認証済みのセッションが要ります' using errcode = '42501';
  end if;
  if (select count(*) from public.invites i
      where i.used_at is null and i.revoked_at is null and i.expires_at > now()) >= 5 then
    raise exception 'create_invite: 未使用の招待が多すぎます(5枚まで)' using errcode = 'P0001';
  end if;
  if (select count(*) from public.app_users) >= 10 then
    raise exception 'create_invite: 利用者は10人までです' using errcode = 'P0001';
  end if;
  code := pg_catalog.replace(gen_random_uuid()::text, '-', '') || pg_catalog.replace(gen_random_uuid()::text, '-', '');
  insert into public.invites (code_hash, note)
  values (pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(code, 'UTF8')), 'hex'), coalesce(pg_catalog.btrim(note), ''));
  return code;
end;
$$;

-- 招待の一覧(コードのハッシュは返さない)。状態は unused / used / expired / revoked
create function public.list_invites()
returns table (id uuid, note text, created_at timestamptz, expires_at timestamptz, status text, account text, used_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_owner_aal2() then
    raise exception 'list_invites: オーナーの2段階認証済みのセッションが要ります' using errcode = '42501';
  end if;
  return query
    select i.id, i.note, i.created_at, i.expires_at,
           case when i.used_at is not null then 'used'
                when i.revoked_at is not null then 'revoked'
                when i.expires_at <= now() then 'expired'
                else 'unused' end,
           i.account, i.used_at
    from public.invites i
    order by i.created_at desc
    limit 50;
end;
$$;

-- 未使用の招待を取り消す。取り消せたら true
create function public.revoke_invite(invite_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.is_owner_aal2() then
    raise exception 'revoke_invite: オーナーの2段階認証済みのセッションが要ります' using errcode = '42501';
  end if;
  update public.invites set revoked_at = now()
  where id = invite_id and used_at is null and revoked_at is null;
  return found;
end;
$$;

-- 利用者の一覧(アカウント名は招待の記録から。オーナーは account が null)
create function public.list_members()
returns table (user_id uuid, account text, is_owner boolean, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_owner_aal2() then
    raise exception 'list_members: オーナーの2段階認証済みのセッションが要ります' using errcode = '42501';
  end if;
  return query
    select a.user_id, (select i.account from public.invites i where i.used_by = a.user_id limit 1), a.is_owner, a.joined_at
    from public.app_users a
    order by a.is_owner desc, a.joined_at;
end;
$$;

-- 利用者を外す:アカウントごと消す(保存・開いた記録・セッションも外部キーの cascade で消え、すぐ読めなくなる)。オーナーは外せない
create function public.remove_member(member_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.is_owner_aal2() then
    raise exception 'remove_member: オーナーの2段階認証済みのセッションが要ります' using errcode = '42501';
  end if;
  if not exists (select 1 from public.app_users a where a.user_id = member_id and not a.is_owner) then
    return false;
  end if;
  delete from public.user_saves where owner_id = member_id;
  delete from public.item_opens where owner_id = member_id;
  delete from public.item_feedback where owner_id = member_id;
  delete from auth.users where id = member_id;
  return true;
end;
$$;

revoke all on function public.create_invite(text), public.list_invites(), public.revoke_invite(uuid),
  public.list_members(), public.remove_member(uuid) from public, anon;
grant execute on function public.create_invite(text), public.list_invites(), public.revoke_invite(uuid),
  public.list_members(), public.remove_member(uuid) to authenticated;

-- ---------------------------------------------------------------
-- 4. 登録の関門:auth.users の insert のトリガー
--    SQL エディタ(postgres・supabase_admin)からの insert だけ素通り(オーナーの作業用)。Auth(supabase_auth_admin)ほか全部の登録を見る。
--    管理画面の Add user・Invite user も Auth を通るので、招待コードが無く失敗する(利用者を足すのは招待だけ)。
--    a. 前:user_metadata.invite_code のハッシュが、未使用・期限内・取り消されていない招待に一致しなければ例外(登録ごと失敗)。
--       メールアドレスは「アカウント名@nodal.invalid」の形だけ(知人のメールアドレスは受け取らない)。
--       一致したら招待を使用済みにし、user_metadata を {display_name: アカウント名} だけに置き換える(コードを残さない)。
--       update ... where used_at is null で行をロックするので、同じコードを同時に使っても2人目は 0 行で例外になる
--    b. 後:その招待を使った人を app_users に入れる(mfa_required = 真)
--    トリガーの関数は呼んだ人の権限で動き、表を触るのは security definer の関数だけ(supabase_auth_admin だけが実行できる)
-- ---------------------------------------------------------------
create function public.invite_consume(new_id uuid, new_email text, invite_code text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_account text;
begin
  if invite_code is null or invite_code !~ '^[0-9a-f]{64}$' then
    raise exception 'invite: 招待コードが要ります' using errcode = '42501';
  end if;
  if new_email is null or new_email !~ '^[a-z0-9_]{3,20}@nodal\.invalid$' then
    raise exception 'invite: アカウント名の形が違います' using errcode = '22023';
  end if;
  v_account := pg_catalog.split_part(new_email, '@', 1);
  -- 人数の確かめから app_users への追加(後のトリガー)までを、登録どうしで1人ずつにする(トランザクションの終わりまで持つ)。
  -- 別々のコードで同時に登録しても、10人の上限を越えない
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('nodal_invite_join'));
  if (select count(*) from public.app_users) >= 10 then
    raise exception 'invite: 利用者は10人までです' using errcode = '42501';
  end if;
  update public.invites
     set used_at = now(), used_by = new_id, account = v_account
   where code_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(invite_code, 'UTF8')), 'hex')
     and used_at is null and revoked_at is null and expires_at > now();
  if not found then
    raise exception 'invite: 招待コードが使えません' using errcode = '42501';
  end if;
  return v_account;
end;
$$;

create function public.invite_join(new_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  insert into public.app_users (user_id, mfa_required)
  select i.used_by, true from public.invites i where i.used_by = new_id
  on conflict (user_id) do nothing;
end;
$$;

create function public.on_auth_user_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  account text;
begin
  -- 素通りさせるのは、オーナーの SQL エディタ(postgres・supabase_admin)だけ。ほかのロールは全部ここを通る(許可の漏れで開かない側に倒す)。
  -- invite_consume を実行できるのは supabase_auth_admin だけなので、Auth が別のロールでつないでいたら登録は権限の例外で失敗する
  if current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;
  account := public.invite_consume(new.id, new.email, new.raw_user_meta_data ->> 'invite_code');
  new.raw_user_meta_data := pg_catalog.jsonb_build_object('display_name', account);
  return new;
end;
$$;

create function public.on_auth_user_after_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('postgres', 'supabase_admin') then
    perform public.invite_join(new.id);
  end if;
  return null;
end;
$$;

revoke all on function public.invite_consume(uuid, text, text), public.invite_join(uuid),
  public.on_auth_user_before_insert(), public.on_auth_user_after_insert() from public, anon, authenticated;
do $$
begin
  -- Supabase の既定の権限で service_role にも付く EXECUTE を外す(試験の模擬には service_role が無い)
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    revoke all on function public.invite_consume(uuid, text, text), public.invite_join(uuid),
      public.on_auth_user_before_insert(), public.on_auth_user_after_insert() from service_role;
  end if;
end;
$$;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.invite_consume(uuid, text, text), public.invite_join(uuid),
  public.on_auth_user_before_insert(), public.on_auth_user_after_insert() to supabase_auth_admin;

create trigger nodal_invite_before_insert before insert on auth.users
  for each row execute function public.on_auth_user_before_insert();
create trigger nodal_invite_after_insert after insert on auth.users
  for each row execute function public.on_auth_user_after_insert();

-- ---------------------------------------------------------------
-- 5. 好みの要約(0006)はオーナーの分だけを数える(知人の保存・開いた記事を毎朝の記事選びに混ぜない)
-- ---------------------------------------------------------------
create or replace function public.pref_summary(days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  until_day date := (now() at time zone 'Asia/Tokyo')::date;
  since_day date;
  saved_rows jsonb;
  opened_rows jsonb;
begin
  if days is null or days < 7 or days > 90 then
    raise exception 'pref_summary: days は 7〜90 です';
  end if;
  since_day := until_day - (days - 1);

  with s as (
    select i.genre, i.tags
    from public.user_saves u
    join public.items i on i.id = u.item_id
    where u.owner_id in (select a.user_id from public.app_users a where a.is_owner)
      and (u.saved_at at time zone 'Asia/Tokyo')::date between since_day and until_day
  )
  select pg_catalog.jsonb_build_object(
    'genres', (select coalesce(pg_catalog.jsonb_object_agg(g.genre, g.n), '{}'::jsonb)
               from (select s.genre, count(*) as n from s where s.genre is not null group by s.genre) g),
    'tags',   (select coalesce(pg_catalog.jsonb_object_agg(t.tag, t.n), '{}'::jsonb)
               from (select tag, count(*) as n from s, pg_catalog.unnest(s.tags) as tag
                     where tag is not null and tag <> ''
                     group by tag having count(*) >= 2 order by count(*) desc, tag limit 30) t)
  ) into saved_rows;

  with o as (
    select i.genre, i.tags
    from public.item_opens x
    join public.items i on i.id = x.item_id
    where x.owner_id in (select a.user_id from public.app_users a where a.is_owner)
      and x.opened_on between since_day and until_day
  )
  select pg_catalog.jsonb_build_object(
    'genres', (select coalesce(pg_catalog.jsonb_object_agg(g.genre, g.n), '{}'::jsonb)
               from (select o.genre, count(*) as n from o where o.genre is not null group by o.genre) g),
    'tags',   (select coalesce(pg_catalog.jsonb_object_agg(t.tag, t.n), '{}'::jsonb)
               from (select tag, count(*) as n from o, pg_catalog.unnest(o.tags) as tag
                     where tag is not null and tag <> ''
                     group by tag having count(*) >= 2 order by count(*) desc, tag limit 30) t)
  ) into opened_rows;

  return pg_catalog.jsonb_build_object(
    'version', 1,
    'days', days,
    'until', pg_catalog.to_char(until_day, 'YYYY-MM-DD'),
    'saved', saved_rows,
    'opened', opened_rows
  );
end;
$$;
revoke all on function public.pref_summary(integer) from public, anon, authenticated, netacho_sync;
grant execute on function public.pref_summary(integer) to netacho_feed;

-- ---------------------------------------------------------------
-- 6. 保存のバックアップ(0008)に owner_id を足す(利用者が2人以上でも、誰の保存か分かって戻せる)
--    戻り値の形が変わるので drop して作り直す
-- ---------------------------------------------------------------
drop function public.backup_user_saves();
create function public.backup_user_saves()
returns table (owner_id uuid, item_id text, saved_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.owner_id, s.item_id, s.saved_at
  from public.user_saves s
  where exists (select 1 from public.app_users u where u.user_id = s.owner_id)
  order by s.owner_id, s.item_id, s.saved_at;
$$;
revoke all on function public.backup_user_saves() from public, anon, authenticated, netacho_sync;
grant execute on function public.backup_user_saves() to netacho_feed;

-- ---------------------------------------------------------------
-- 7. 適用の記録
-- ---------------------------------------------------------------
insert into public.schema_migrations (version) values ('0009');

commit;

-- ---------------------------------------------------------------
-- 8. 戻し方(必要なとき、SQL エディタで1つのトランザクションで)
--    先に Auth の設定で新規登録をオフに戻す(逆の順だと、その間は誰でも登録できる)。
--    次に drop trigger nodal_invite_before_insert on auth.users; drop trigger nodal_invite_after_insert on auth.users;
--    招待で入った人は remove_member で外す。
-- ---------------------------------------------------------------

-- ---------------------------------------------------------------
-- 9. 試験で確かめること(sync/tests/test_invites.py)
--    a. オーナーかつ aal2 だけが招待を作れる・一覧を見られる・取り消せる・外せる(aal1・知人・anon は不可)
--    b. コードは1回だけ。期限切れ・取り消し・違うコード・コード無し・形の違うメールアドレスは登録ごと失敗
--    c. 登録すると app_users に mfa_required = 真で入り、user_metadata は display_name だけになる
--    d. mfa_required の人は aal1 では全部の表で 0 行、aal2 で読める
--    e. postgres からの auth.users の insert は素通り(既存の試験・オーナーの作業)。それ以外のロール(authenticated など)の insert は失敗する
--    f. 招待の表は authenticated・anon から読めない
--    g. pref_summary はオーナーの分だけ、backup_user_saves は owner_id つき
--    h. 2回流すと失敗する
-- ---------------------------------------------------------------
