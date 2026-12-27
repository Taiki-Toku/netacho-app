-- 試験だけで使う Supabase の模擬の土台(本番には流さない)。
-- 本物の Supabase にある anon・authenticated のロール、auth.users、auth.uid() を真似る。
-- 新しい表に anon・authenticated の権限が自動で付く、厳しい側の既定の権限にしてある(0001 以降の revoke が効くことを確かめるため)。
create role anon nologin;
create role authenticated nologin;
do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end;
$$;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
-- 0007(FUT-10)のための模擬:JWT の中身(auth.jwt())と、認証アプリの要素(auth.mfa_factors)。本物は列がもっと多く、status は enum
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim', true), ''),
                  nullif(current_setting('request.jwt.claims', true), ''))::jsonb
$$;
grant execute on function auth.jwt() to anon, authenticated;
create table auth.mfa_factors (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null check (status in ('unverified', 'verified'))
);
-- 0009(招待)のための模擬:Auth が使うロール(本物では auth.users の持ち主)と、auth.users のメールアドレス・user_metadata の列
create role supabase_auth_admin nologin;
alter table auth.users add column email text, add column raw_user_meta_data jsonb;
grant usage on schema auth to supabase_auth_admin;
grant select, insert, update on auth.users to supabase_auth_admin;
-- 0010 の更新試験に使う Auth の列
alter table auth.users add column email_change varchar(255), add column encrypted_password varchar(255);
