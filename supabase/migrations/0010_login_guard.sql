-- NODAL:0010 オーナーの2段階認証と招待アカウントのメールアドレスを守る
-- 前提:0009 を適用済み。確認から記録までを1つのトランザクションで流す。
begin;

-- ---------------------------------------------------------------
-- 0. 適用順と二重適用を確かめる
-- ---------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.schema_migrations where version = '0010') then
    raise exception '0010 は適用済みです';
  end if;
  if not exists (select 1 from public.schema_migrations where version = '0009') then
    raise exception '0010 には 0009 の適用が必要です';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 1. オーナー本人の確認済みの要素を確保してから、0009 の aal2 の条件を有効にする
-- ---------------------------------------------------------------
do $$
declare
  owner_id uuid;
begin
  select user_id into owner_id from public.app_users where is_owner for update;
  if found then
    -- 確認した要素の削除や状態の変更は、この処理の確定まで待たせる。
    perform 1 from auth.mfa_factors f
      where f.user_id = owner_id and f.status = 'verified' limit 1 for share;
    if not found then
      raise exception '0010 にはオーナー本人の確認済みの認証要素が必要です';
    end if;
    update public.app_users set mfa_required = true where user_id = owner_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 2. 招待アカウントのメールアドレスと変更先を固定する
--    更新者の判定はトリガーの WHEN で行う。オーナーの照合だけを関数の権限で行い、
--    Auth に app_users の読み取り権限を渡さない。
-- ---------------------------------------------------------------
create function public.on_auth_user_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.app_users a where a.user_id = old.id and a.is_owner) then
    raise exception '招待アカウントのメールアドレスは固定です' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.on_auth_user_before_update() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    revoke all on function public.on_auth_user_before_update() from service_role;
  end if;
end;
$$;

-- 変更先の未指定は NULL と空文字を同じ扱いにする。
create trigger nodal_login_before_update before update on auth.users
  for each row
  when (current_user not in ('postgres', 'supabase_admin')
        and old.email like '%@nodal.invalid'
        and (new.email is distinct from old.email
             or coalesce(new.email_change, '') is distinct from coalesce(old.email_change, '')))
  execute function public.on_auth_user_before_update();

-- ---------------------------------------------------------------
-- 3. 適用の記録
-- ---------------------------------------------------------------
insert into public.schema_migrations (version) values ('0010');

commit;

-- ---------------------------------------------------------------
-- 4. 戻し方(SQL エディタで1つのトランザクションで)
--    drop trigger nodal_login_before_update on auth.users;
--    drop function public.on_auth_user_before_update();
--    適用時と同じオーナーであることを確認し、記録しておいた mfa_required の値に戻す。
--    delete from public.schema_migrations where version = '0010';
-- ---------------------------------------------------------------

-- ---------------------------------------------------------------
-- 5. 試験で確かめること(sync/tests/test_login_guard.py)
--    a. 本人の確認済み要素を必須とし、オーナー不在は通す。適用順と二重適用を検査する。
--    b. オーナーは対象の6表で aal1 は0行、aal2 は読み取り可。
--    c. 招待アカウントのメールを固定し、パスワード・表示名の更新と利用者の削除を保つ。
--    d. オーナーと管理用ロールの更新を通し、関数の実行権限を制限する。
-- ---------------------------------------------------------------
