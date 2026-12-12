// 週刊のまとめ(FUT-04 の後半、詳細設計 12章):配信日で区切った7日間のニュースを、よく出たタグ・保存したもの・ジャンルごとにまとめる。
// 新しいデータ・通信は無い(読み込み済みのネタと保存の一覧から作る)。タグとジャンル名は React の描画でそのまま文字として出す
import { useEffect } from 'react'
import { hrefFor, replaceRoute } from '../app/router.ts'
import { ArticleRow } from '../components/ArticleRow.tsx'
import { EmptyState } from '../components/EmptyState.tsx'
import { genreLabelMap, genreLabelOf, groupByGenre, itemsBetween, latestDate, shiftDate, topTags, weekOf } from '../data/queries.ts'
import type { LoadedData } from '../data/source.ts'
import { useUserState } from '../data/userStore.ts'
import { formatDateOnlyLong } from '../lib/format.ts'
import pageStyles from '../components/page.module.css'
import styles from './WeeklyScreen.module.css'

const TAG_LIMIT = 8

interface WeeklyScreenProps {
  data: LoadedData
  /** URL の日付(週の最後の日)。null は日付なし、'' は形の違う・暦に無い日付 */
  end: string | null
}

export function WeeklyScreen({ data, end }: WeeklyScreenProps) {
  const latest = latestDate(data.items)
  const saved = useUserState().saved

  // 日付なしで開いたら、最新の配信日で終わる週の URL に置き換える(履歴に積まない)
  useEffect(() => {
    if (end === null && latest !== null) replaceRoute({ name: 'weekly', end: latest })
  }, [end, latest])

  const selected = end ?? latest
  const week = selected !== null && selected !== '' ? weekOf(selected) : null
  const items = week !== null ? itemsBetween(data.items, week.start, week.end) : []
  const savedSet = new Set(saved)
  const savedThisWeek = items.filter((item) => savedSet.has(item.id))
  const tags = topTags(items, TAG_LIMIT)
  const groups = groupByGenre(items, data.genres)
  const labels = genreLabelMap(data.genres)

  // 前の週:この週より前にニュースがあれば7日前。次の週:最新の配信日より前で終わる週なら7日後(最新の日を超えない)
  const prev = week !== null && data.items.some((item) => item.date < week.start) ? shiftDate(week.end, -7) : null
  const next = week !== null && latest !== null && week.end < latest ? minDate(shiftDate(week.end, 7), latest) : null

  return (
    <section aria-labelledby="weekly-title">
      <h1 id="weekly-title" className={pageStyles.heading} tabIndex={-1}>
        週刊のまとめ
      </h1>
      {week === null ? (
        <EmptyState title="まとめるニュースがありません" text="配信が届くと、ここで1週間分をまとめて読めます。" spaced />
      ) : (
        <>
          <p className={pageStyles.subtitle}>
            {formatDateOnlyLong(week.start)} 〜 {formatDateOnlyLong(week.end)}。ニュース {items.length}本・保存 {savedThisWeek.length}本
          </p>
          <nav className={styles.picker} aria-label="週を選ぶ">
            <WeekLink end={prev} label="前の週" />
            <WeekLink end={next} label="次の週" />
          </nav>

          {items.length === 0 ? (
            <EmptyState title="この週のニュースはありません" text="前の週・次の週を選んでください。" spaced />
          ) : (
            <>
              {tags.length > 0 ? (
                <section aria-labelledby="weekly-tags">
                  <div className={pageStyles.sectionHead}>
                    <h2 id="weekly-tags" className={pageStyles.sectionTitle}>
                      よく出たタグ
                    </h2>
                    <span className={pageStyles.caption}>押すと年表</span>
                  </div>
                  <ul className={styles.tags}>
                    {tags.map((entry) => (
                      <li key={entry.tag}>
                        <a className={styles.tag} href={hrefFor({ name: 'timeline', tag: entry.tag })}>
                          {entry.tag}
                          <span className={styles.count}>{entry.count}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {savedThisWeek.length > 0 ? (
                <section aria-labelledby="weekly-saved">
                  <div className={pageStyles.sectionHead}>
                    <h2 id="weekly-saved" className={pageStyles.sectionTitle}>
                      この週に保存したもの
                    </h2>
                    <span className={pageStyles.caption}>{savedThisWeek.length}本</span>
                  </div>
                  <ol className={pageStyles.list} aria-label="この週に保存したニュース">
                    {savedThisWeek.map((item) => (
                      <ArticleRow key={item.id} item={item} genreLabel={genreLabelOf(item, labels)} headingLevel={3} oneLineLead from={{ kind: 'saved' }} />
                    ))}
                  </ol>
                </section>
              ) : null}

              {groups.map((group) => (
                <section key={group.id ?? '-'} aria-labelledby={`weekly-genre-${group.id ?? 'other'}`}>
                  <div className={pageStyles.sectionHead}>
                    <h2 id={`weekly-genre-${group.id ?? 'other'}`} className={pageStyles.sectionTitle}>
                      {group.label}
                    </h2>
                    <span className={pageStyles.caption}>{group.items.length}本</span>
                  </div>
                  <ol className={pageStyles.list} aria-label={`${group.label}のニュース`}>
                    {group.items.map((item) => (
                      <ArticleRow key={item.id} item={item} genreLabel={genreLabelOf(item, labels)} headingLevel={3} oneLineLead />
                    ))}
                  </ol>
                </section>
              ))}
            </>
          )}
        </>
      )}
      {data.source === 'fixtures' ? <p className={pageStyles.sampleNote}>表示しているのは、すべて見本用の架空データです。</p> : null}
    </section>
  )
}

function minDate(a: string, b: string): string {
  return a < b ? a : b
}

/** 前の週・次の週。端では押せない文字にする */
function WeekLink({ end, label }: { end: string | null; label: string }) {
  if (end === null) return <span className={styles.weekDisabled}>{label}</span>
  return (
    <a className={styles.weekLink} href={hrefFor({ name: 'weekly', end })} aria-label={`${label}(${formatDateOnlyLong(end)}まで)`}>
      {label}
    </a>
  )
}
