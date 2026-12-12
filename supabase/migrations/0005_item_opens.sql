-- NODAL:0005 開いた記事の記録(フェーズ2 段2。REQ-F-18・REQ-N-08)
-- 状態:v1(2026-12-12)。CI の PostgreSQL 16(Supabase の模擬の土台)で、下の 5章の試験を確かめる(sync/tests/test_item_opens.py)。
-- 正とする文書:詳細設計 7.5(netacho-infra の docs/03_詳細設計書.md)
-- 前提:0001〜0004 を適用済み。全体を1つのトランザクションで流す(途中で失敗したら何も変わらない)。

begin;

-- ---------------------------------------------------------------
-- 0. 二重に流していないことを確かめる(基本設計 5.7)
-- ---------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.schema_migrations where version = '0005') then
    raise exception '0005 は適用済みです';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 1. 表:1行=「その日(日本時間)にその記事を開いた」。同じ日に何回開いても1行
--    owner_id と opened_on は既定の値だけ(アプリからは入れられない。2 の列の権限)
--    外部キーは restrict(user_saves と同じ)
-- ---------------------------------------------------------------
create table public.item_opens (
  owner_id  uuid not null default auth.uid() references auth.users (id) on delete restrict,
  item_id   text not null references public.items (id) on delete restrict,
  opened_on date not null default (now() at time zone 'Asia/Tokyo')::date,
  primary key (owner_id, item_id, opened_on)
);

-- ---------------------------------------------------------------
-- 2. 権限:まず全部取り上げ、authenticated に select・delete と、item_id の列だけの insert を与える
--    update は誰にも与えない。anon・netacho_sync・netacho_feed には与えない(段3は 0006 の関数だけ)
-- ---------------------------------------------------------------
revoke all on public.item_opens from public, anon, authenticated;
grant select, delete on public.item_opens to authenticated;
grant insert (item_id) on public.item_opens to authenticated;

-- ---------------------------------------------------------------
-- 3. RLS:本人の行だけ。許可ユーザー(app_users)でなければ何もできない
-- ---------------------------------------------------------------
alter table public.item_opens enable row level security;

create policy item_opens_read_own on public.item_opens
  for select to authenticated
  using (owner_id = (select auth.uid()) and public.is_app_user());

create policy item_opens_insert_own on public.item_opens
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and public.is_app_user());

create policy item_opens_delete_own on public.item_opens
  for delete to authenticated
  using (owner_id = (select auth.uid()) and public.is_app_user());

-- ---------------------------------------------------------------
-- 4. 適用の記録
-- ---------------------------------------------------------------
insert into public.schema_migrations (version) values ('0005');

commit;

-- ---------------------------------------------------------------
-- 5. 試験で確かめること(TST-PREF-11・12)
--    a. anon は item_opens を読めず、書けない
--    b. app_users に無い authenticated は 0 行しか読めず、入れられない
--    c. 利用者 A は B の行を読めず、消せない
--    d. authenticated は owner_id・opened_on を入れられず、update できない。同じ日の2回目は 23505
--    e. netacho_sync・netacho_feed は読めない
--    f. 0005 を2回流すと、2回目は何も変えずに失敗する
-- ---------------------------------------------------------------
