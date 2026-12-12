-- NODAL:0008 保存(user_saves)のバックアップ用の読み出し(運用設計の案 8.2 の a。基本設計 6.2)
-- 状態:v1(2026-12-12)。CI の PostgreSQL 16(Supabase の模擬の土台)で、下の 4章の試験を確かめる(sync/tests/test_backup_saves.py)。
-- 前提:0001〜0007 を適用済み。利用者が2人以上になったら、owner_id を返さない形を見直す。全体を1つのトランザクションで流す(途中で失敗したら何も変わらない)。

begin;

-- ---------------------------------------------------------------
-- 0. 二重に流していないことを確かめる(基本設計 5.7)
-- ---------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.schema_migrations where version = '0008') then
    raise exception '0008 は適用済みです';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 1. 関数:app_users の利用者の保存を、記事の id と保存した時刻だけにして返す
--    security definer:user_saves を、作った人(postgres)の権限で読む。netacho_feed に表の権限は渡さない(RLS も変えない)。
--    返すのは item_id と saved_at だけ(利用者の id は返さない。今は利用者が1人なので、戻すときは app_users の1人に付け直す)。
--    行は item_id の順。search_path は空(名前の差し替えを防ぐ)
-- ---------------------------------------------------------------
create function public.backup_user_saves()
returns table (item_id text, saved_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.item_id, s.saved_at
  from public.user_saves s
  where exists (select 1 from public.app_users u where u.user_id = s.owner_id)
  order by s.item_id, s.saved_at;
$$;

-- ---------------------------------------------------------------
-- 2. 権限:netacho_feed(backup.yml が使うロール)だけが実行できる(0006 と同じ形。service_role は使わない。K-021)
-- ---------------------------------------------------------------
revoke all on function public.backup_user_saves() from public, anon, authenticated, netacho_sync;
grant execute on function public.backup_user_saves() to netacho_feed;

-- ---------------------------------------------------------------
-- 3. 適用の記録
-- ---------------------------------------------------------------
insert into public.schema_migrations (version) values ('0008');

commit;

-- ---------------------------------------------------------------
-- 4. 試験で確かめること
--    a. netacho_feed だけが呼べる(anon・authenticated・netacho_sync は不可)
--    b. 返すのは app_users の利用者の行だけで、列は item_id と saved_at だけ
--    c. netacho_feed は user_saves を直接は読めないまま
--    d. 0008 を2回流すと、2回目は何も変えずに失敗する
-- ---------------------------------------------------------------
