// 系譜タイムライン(FUT-04、詳細設計 11章):1つのタグが付いたニュースを、配信日の古い順に月ごとに並べる。
// 入口はさがすの結果(検索語がタグと一致したとき)。タグは外から来た文字なので、React の描画でそのまま文字として出す
import { hrefFor } from '../app/router.ts'
import { ArticleRow } from '../components/ArticleRow.tsx'
import { EmptyState } from '../components/EmptyState.tsx'
import { genreLabelMap, genreLabelOf, groupByMonth, itemsWithTag } from '../data/queries.ts'
import type { LoadedData } from '../data/source.ts'
import pageStyles from '../components/page.module.css'

function monthLabel(month: string): string {
  const [year, m] = month.split('-')
  return year !== undefined && m !== undefined ? `${year}年${String(Number(m))}月` : month
}

export function TimelineScreen({ data, tag }: { data: LoadedData; tag: string }) {
  const items = itemsWithTag(data.items, tag)
  const labels = genreLabelMap(data.genres)
  const groups = groupByMonth(items)
  const first = items.at(0)
  const last = items.at(-1)

  return (
    <section aria-labelledby="timeline-title">
      <h1 id="timeline-title" className={pageStyles.heading} tabIndex={-1}>
        {tag === '' ? '年表' : `「${tag}」の年表`}
      </h1>
      {/* タグ無しの URL(#/timeline)は、空のかっこを見出しにせず、入口の案内を出す */}
      {tag === '' ? (
        <EmptyState title="タグが選ばれていません" text="さがすの結果から、タグの年表を開けます。" spaced />
      ) : items.length === 0 ? (
        <EmptyState title="このタグのニュースはありません" text="さがすで別の言葉を試してください。" spaced />
      ) : (
        <>
          <p className={pageStyles.caption}>
            {items.length}件、古い順{first !== undefined && last !== undefined ? `。${first.date} 〜 ${last.date}` : ''}
          </p>
          {groups.map((group) => (
            <section key={group.month} aria-labelledby={`timeline-${group.month}`}>
              <div className={pageStyles.sectionHead}>
                <h2 id={`timeline-${group.month}`} className={pageStyles.sectionTitle}>
                  {monthLabel(group.month)}
                </h2>
                <span className={pageStyles.caption}>{group.items.length}件</span>
              </div>
              <ol className={pageStyles.list} aria-label={`${monthLabel(group.month)}のニュース`}>
                {group.items.map((item) => (
                  <ArticleRow key={item.id} item={item} genreLabel={genreLabelOf(item, labels)} headingLevel={3} />
                ))}
              </ol>
            </section>
          ))}
        </>
      )}
      <a className={pageStyles.textLink} href={hrefFor({ name: 'search', q: tag })}>
        {tag === '' ? 'さがすを開く' : `「${tag}」をさがすで見る`}
      </a>
    </section>
  )
}
