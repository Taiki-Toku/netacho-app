-- NODAL:0007 認証アプリ(TOTP)を登録した利用者には、2段目まで済んだセッション(aal2)を求める(フェーズ2 FUT-10)
-- 状態:v1(2026-12-12)。CI の PostgreSQL 16(Supabase の模擬の土台)で、下の 3章の試験を確かめる(sync/tests/test_require_aal2.py)。
-- 正とする文書:詳細設計 9.2(netacho-infra の docs/03_詳細設計書.md)
-- 前提:0001〜0006 を適用済み。全体を1つのトランザクションで流す(途中で失敗したら何も変わらない)。

begin;

-- ---------------------------------------------------------------
-- 0. 二重に流していないことを確かめる(基本設計 5.7)
-- ---------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.schema_migrations where version = '0007') then
    raise exception '0007 は適用済みです';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 1. is_app_user() を置き換える(名前・引数・戻り値・権限は 0001 のまま)
--    今まで:app_users にいること
--    足す条件:本人に verified の認証アプリ(auth.mfa_factors)があるなら、JWT の aal が aal2 であること
--    items・feed_entries・genres・item_feedback・user_saves・item_opens の RLS は、この関数を通してまとめて効く。
--    登録の前(要素が無い・unverified だけ)は今までどおりなので、流した時点で締め出されない。
--    security definer:auth.mfa_factors を読むのは、この関数の中だけ。search_path は空(名前の差し替えを防ぐ)
-- ---------------------------------------------------------------
create or replace function public.is_app_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_users where user_id = (select auth.uid()))
     and (
       not exists (
         select 1 from auth.mfa_factors f
         where f.user_id = (select auth.uid()) and f.status = 'verified'
       )
       or coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
     );
$$;

-- create or replace は権限を保つが、念のため 0001 と同じ形に揃える
revoke all on function public.is_app_user() from public, anon;
grant execute on function public.is_app_user() to authenticated;

-- ---------------------------------------------------------------
-- 2. 適用の記録
-- ---------------------------------------------------------------
insert into public.schema_migrations (version) values ('0007');

commit;

-- ---------------------------------------------------------------
-- 3. 試験で確かめること(TST-AUTH2-01〜04)
--    a. 要素なしの利用者は aal1 で今までどおり読める
--    b. verified の要素がある利用者は aal1 では全部の表で 0 行・書けない、aal2 で読める
--    c. unverified の要素だけなら aal1 で読める
--    d. 0007 を2回流すと、2回目は何も変えずに失敗する
-- ---------------------------------------------------------------
