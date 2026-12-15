// 公式のお知らせ:RSS をそのまま並べる。「AIによる要約はしていません」と明記(仕様 4 章 3)
import { useMemo } from 'react'
import type { FeedFilter } from '../app/router.ts'
import { EmptyState } from '../components/EmptyState.tsx'
import { FeedRow } from '../components/FeedRow.tsx'
import { FilterChips } from '../components/FilterChips.tsx'
import { announcements, explainerIndex, isNewEntry } from '../data/queries.ts'
import type { LoadedData } from '../data/source.ts'
import pageStyles from '../components/page.module.css'

interface FeedScreenProps {
  data: LoadedData
  kind: FeedFilter
  /** この画面に入る前に見た時刻。これより後に入った行に「新着」の印を付ける。null なら付けない */
  newSince?: string | null
}

export function FeedScreen({ data, kind, newSince = null }: FeedScreenProps) {
  const entries = announcements(data.feed, kind)
  // 解説の記事は、読み込み済みのネタから引く(問い合わせを増やさない。詳細設計 5.12.2)
  const explainers = useMemo(() => explainerIndex(data.items), [data.items])
  return (
    <section aria-labelledby="feed-title">
      <h1 id="feed-title" className={pageStyles.heading} tabIndex={-1}>
        公式のお知らせ
      </h1>
      <p className={pageStyles.subtitle}>各社が公式に配信している情報を、そのまま並べています。AI による要約はしていません。</p>
      {data.feedError !== null ? (
        <p className={pageStyles.caption} role="status">
          {data.feedError}
        </p>
      ) : null}
      <div className={pageStyles.toolbar}>
        <FilterChips current={kind} routeFor={(next) => ({ name: 'feed', kind: next })} />
        <span className={pageStyles.caption}>{entries.length}件</span>
      </div>
      {entries.length === 0 && data.feedError !== null ? (
        // 読めなかったとき(feed は空)は「該当なし」と取り違えないよう、失敗と書く
        <EmptyState title="お知らせを読み込めませんでした" text="通信の状態を確かめて、もう一度読み込んでください。" />
      ) : entries.length === 0 ? (
        <EmptyState title="該当するお知らせがありません" text={kind === 'all' ? '配信が届くと、ここに並びます。' : '別の種類を選んでください。'} />
      ) : (
        <ul className={pageStyles.list} aria-label="公式のお知らせ">
          {entries.map((entry) => (
            <FeedRow key={entry.id} entry={entry} isNew={isNewEntry(entry, newSince)} explainer={explainers.get(entry.id)} />
          ))}
        </ul>
      )}
    </section>
  )
}
