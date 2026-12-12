-- NODAL:0006 好みの件数の要約(フェーズ2 段3。REQ-F-19)
-- 状態:v1(2026-12-12)。CI の PostgreSQL 16(Supabase の模擬の土台)で、下の 4章の試験を確かめる(sync/tests/test_pref_summary.py)。
-- 正とする文書:詳細設計 7.6(netacho-infra の docs/03_詳細設計書.md)
-- 前提:0001〜0005 を適用済み。全体を1つのトランザクションで流す(途中で失敗したら何も変わらない)。

begin;

-- ---------------------------------------------------------------
-- 0. 二重に流していないことを確かめる(基本設計 5.7)
-- ---------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.schema_migrations where version = '0006') then
    raise exception '0006 は適用済みです';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 1. 関数:直近 days 日の保存と開いた記事を、ジャンル別・タグ別の件数だけにして返す
--    security definer:user_saves・item_opens・items を、作った人(postgres)の権限で読む。
--    返すのは件数だけ(記事の id・題・日付・利用者の id は返さない)。数えるのは app_users の利用者の行だけ。
--    tags は件数の多い順に 30 個まで、2 未満は出さない。search_path は空(名前の差し替えを防ぐ)
-- ---------------------------------------------------------------
create function public.pref_summary(days integer default 30)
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

  -- 対象の記事のジャンルとタグ(保存)
  with s as (
    select i.genre, i.tags
    from public.user_saves u
    join public.items i on i.id = u.item_id
    where u.owner_id in (select a.user_id from public.app_users a)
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

  -- 対象の記事のジャンルとタグ(開いた日の数)
  with o as (
    select i.genre, i.tags
    from public.item_opens x
    join public.items i on i.id = x.item_id
    where x.owner_id in (select a.user_id from public.app_users a)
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

-- ---------------------------------------------------------------
-- 2. 権限:netacho_feed(feed.yml の受け渡しの step が使うロール)だけが実行できる
-- ---------------------------------------------------------------
revoke all on function public.pref_summary(integer) from public, anon, authenticated, netacho_sync;
grant execute on function public.pref_summary(integer) to netacho_feed;

-- ---------------------------------------------------------------
-- 3. 適用の記録
-- ---------------------------------------------------------------
insert into public.schema_migrations (version) values ('0006');

commit;

-- ---------------------------------------------------------------
-- 4. 試験で確かめること(TST-PREF-15・16)
--    a. netacho_feed だけが呼べる(anon・authenticated・netacho_sync は不可)
--    b. days が 7〜90 の外・null なら例外
--    c. 件数が合う。期間の外・app_users にいない人の行は数えない
--    d. tags は 2 以上・30 個まで。結果に記事の id・題・日付・利用者の id を含まない
--    e. 0006 を2回流すと、2回目は何も変えずに失敗する
-- ---------------------------------------------------------------
