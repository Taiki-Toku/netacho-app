// 公式のお知らせの行。ベンダーのロゴは使わず、製品名の頭文字の札(1文字。出典の札と同じ作り方。仕様 4 章 3、4 章末「共通」)。
// 見出しは https: の URL のときだけリンク(新しいタブ)。それ以外は文字のまま
import { FEED_KIND_LABELS, PUBLISHED_UNKNOWN } from '../data/labels.ts'
import { sourceInitial } from '../data/sourceName.ts'
import type { FeedEntry, Item } from '../data/types.ts'
import { formatJstDateTime } from '../lib/format.ts'
import { httpsHref } from '../lib/safeUrl.ts'
import { ExplainerLink } from './ExplainerLink.tsx'
import { FeedSummary } from './FeedSummary.tsx'
import { NewMark } from './NewMark.tsx'
import { PlainPill } from './SeverityPill.tsx'
import { TranslationLine } from './TranslationLine.tsx'
import styles from './FeedRow.module.css'

interface FeedRowProps {
  entry: FeedEntry
  /** 前に見た後に入った行なら true(「新着」の印。詳細設計 5.12.3) */
  isNew?: boolean
  /** この行を解説した翌朝のニュース。無ければリンクを出さない(詳細設計 5.12.2) */
  explainer?: Item
}

export function FeedRow({ entry, isNew = false, explainer }: FeedRowProps) {
  const href = httpsHref(entry.url)
  const kindLabel = entry.status !== '' ? `${FEED_KIND_LABELS[entry.kind]} ${entry.status}` : FEED_KIND_LABELS[entry.kind]
  const title = entry.title !== '' ? entry.title : '(見出しなし)'
  // 訳があるときは、原文が英語(英日の翻訳の元)なので、原文の文字にだけ lang="en" を付ける(読み上げの言語を切り替える)。
  // 「(新しいタブで開く)」は日本語のままにするため、リンク全体には付けない
  const titleText = entry.title !== '' && entry.titleJa !== undefined ? <span lang="en">{title}</span> : title
  return (
    <li className={styles.row}>
      <div className={styles.badge} aria-hidden="true">
        {sourceInitial(entry.product)}
      </div>
      <div className={styles.body}>
        <div className={styles.top}>
          {isNew ? <NewMark /> : null}
          <strong>{entry.product}</strong>
          <PlainPill>{kindLabel}</PlainPill>
          <span className={styles.when}>{entry.publishedAt === '' ? PUBLISHED_UNKNOWN : formatJstDateTime(entry.publishedAt)}</span>
        </div>
        <p className={styles.title}>
          {href === null ? (
            titleText
          ) : (
            <a className={styles.link} href={href} target="_blank" rel="noopener noreferrer">
              {titleText}
              <span className="visually-hidden">(新しいタブで開く)</span>
            </a>
          )}
        </p>
        {/* 訳はリンクの外(原文の段落の次)に置く。訳が無ければ何も出さない */}
        <TranslationLine original={entry.title} translation={entry.titleJa} />
        {/* 説明文の先頭2行(訳があれば訳)と、翌朝の解説へのリンク。どちらも無ければ何も出さない */}
        <FeedSummary entry={entry} variant="clamp" />
        <ExplainerLink item={explainer} />
      </div>
    </li>
  )
}
