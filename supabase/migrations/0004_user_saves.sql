-- NODAL:0004 保存をアカウントに持つ(フェーズ2 段1。REQ-F-07 改・REQ-N-08)
-- 状態:v1(2026-12-12)。CI の PostgreSQL 16(Supabase の模擬の土台)で、下の 5章の試験を確かめる(sync/tests/test_user_saves.py)。
-- 正とする文書:詳細設計 7.2(netacho-infra の docs/03_詳細設計書.md)
-- 前提:0001〜0003 を適用済み。全体を1つのトランザクションで流す(途中で失敗したら何も変わらない)。

begin;

-- ---------------------------------------------------------------
-- 0. 二重に流していないことを確かめる(基本設計 5.7)
-- ---------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.schema_migrations where version = '0004') then
    raise exception '0004 は適用済みです';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 1. 表
--    owner_id:保存した本人。既定はログイン中の利用者(アプリは送らない)
--    外部キーは restrict(記事や利用者を消すと、保存まで消えるのを防ぐ。0002 の item_feedback と同じ)
-- ---------------------------------------------------------------
create table public.user_saves (
  owner_id uuid        not null default auth.uid() references auth.users (id) on delete restrict,
  item_id  text        not null references public.items (id) on delete restrict,
  saved_at timestamptz not null default now(),
  primary key (owner_id, item_id)
);

-- ---------------------------------------------------------------
-- 2. 権限:まず全部取り上げ、authenticated に select / insert / delete だけを与える
--    update は与えない(付け外しは行の追加と削除)。anon・netacho_sync・netacho_feed には与えない
-- ---------------------------------------------------------------
revoke all on public.user_saves from public, anon, authenticated;
grant select, insert, delete on public.user_saves to authenticated;

-- ---------------------------------------------------------------
-- 3. RLS:本人の行だけ。許可ユーザー(app_users)でなければ何もできない
-- ---------------------------------------------------------------
alter table public.user_saves enable row level security;

create policy user_saves_read_own on public.user_saves
  for select to authenticated
  using (owner_id = (select auth.uid()) and public.is_app_user());

create policy user_saves_insert_own on public.user_saves
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and public.is_app_user());

create policy user_saves_delete_own on public.user_saves
  for delete to authenticated
  using (owner_id = (select auth.uid()) and public.is_app_user());

-- ---------------------------------------------------------------
-- 4. 端末の保存を1回だけ移す関数(詳細設計 7.2・7.3)
--    security invoker:呼んだ本人の権限と RLS のまま動く(他人の行は入れられない)
--    items に無い id は飛ばし、保存済みは入れない。入れた件数を返す
--    saved_at は配列の並び(先頭が古い)を保つよう、後ろほど新しくする(1 ミリ秒ずつ)
-- ---------------------------------------------------------------
create function public.import_saves(ids text[])
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  n integer;
  inserted integer;
begin
  -- cardinality は全要素の数(多次元の配列でも上限をすり抜けない)。1次元だけを受ける
  if ids is not null and array_ndims(ids) > 1 then
    raise exception 'import_saves: 1次元の配列だけを受けます';
  end if;
  n := coalesce(cardinality(ids), 0);
  if n > 500 then
    raise exception 'import_saves: 一度に移せるのは 500 件までです';
  end if;
  insert into public.user_saves (owner_id, item_id, saved_at)
  select (select auth.uid()), t.id, now() - (n - t.ord) * interval '1 millisecond'
  from unnest(ids) with ordinality as t(id, ord)
  where exists (select 1 from public.items i where i.id = t.id)
  on conflict (owner_id, item_id) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;
revoke all on function public.import_saves(text[]) from public, anon, authenticated;
grant execute on function public.import_saves(text[]) to authenticated;

-- ---------------------------------------------------------------
-- 5. 適用の記録
-- ---------------------------------------------------------------
insert into public.schema_migrations (version) values ('0004');

commit;

-- ---------------------------------------------------------------
-- 6. 試験で確かめること(TST-PREF-01〜05)
--    a. anon は user_saves を読めず、書けず、import_saves を呼べない
--    b. app_users に無い authenticated は 0 行しか読めず、入れられない
--    c. 利用者 A は B の行を読めず、消せず、B の owner_id では入れられない
--    d. authenticated は update できない。netacho_sync・netacho_feed は読めない
--    e. import_saves は items に無い id と重複を飛ばし、入れた件数を返し、並びを保つ。501 件と2次元の配列で失敗する
--    f. 0004 を2回流すと、2回目は何も変えずに失敗する
-- ---------------------------------------------------------------
