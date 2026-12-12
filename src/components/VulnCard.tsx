// 脆弱性のカード:深刻度、公開日、CVE 番号(詳細へのリンク)、製品、CVSS、状況(仕様 4 章 4)
import { hrefFor, type SeverityFilter } from '../app/router.ts'
import { PUBLISHED_UNKNOWN } from '../data/labels.ts'
import type { FeedEntry } from '../data/types.ts'
import { formatCvss, formatJstDate } from '../lib/format.ts'
import { ExploitedMark } from './ExploitedMark.tsx'
import { NewMark } from './NewMark.tsx'
import { SeverityPill } from './SeverityPill.tsx'
import { TranslationLine } from './TranslationLine.tsx'
import styles from './VulnCard.module.css'

export function vulnName(entry: FeedEntry): string {
  return entry.cve !== '' ? entry.cve : 'CVE番号なし'
}

interface VulnCardProps {
  entry: FeedEntry
  /** 見出しの段階。h1 の直下に並ぶ一覧では 2、h2 の区切りの下では 3 */
  headingLevel?: 2 | 3
  /** 一覧で絞っていた深刻度。詳細のリンクに ?sev= を付け、詳細の前後をその絞りの中で決める(トップ・さがすは「すべて」) */
  severity?: SeverityFilter
  /** 前に見た後に入った脆弱性なら true(「新着」の印。詳細設計 5.12.3) */
  isNew?: boolean
}

// リンクは CVE 番号の <a> 1つだけ(読み上げの名前は CVE 番号)。CSS でリンクの ::after をカードいっぱいに広げ、
// カードのどこを押しても開く(詳細設計 5.6.1)。訳の行はリンクの外のまま
export function VulnCard({ entry, headingLevel = 3, severity = 'all', isNew = false }: VulnCardProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <li className={styles.card}>
      <div className={styles.top}>
        {/* 新着の札は深刻度の札と1組にして左に寄せる(公開日は右のまま) */}
        <span className={styles.marks}>
          {isNew ? <NewMark /> : null}
          <SeverityPill severity={entry.severity} />
          {entry.exploited === true ? <ExploitedMark /> : null}
        </span>
        {/* 公開日が分からないときは「公開 」を付けずに「公開日不明」だけ */}
        <span>{entry.publishedAt === '' ? PUBLISHED_UNKNOWN : `公開 ${formatJstDate(entry.publishedAt)}`}</span>
      </div>
      <div className={styles.main}>
        <div className={styles.body}>
          <Heading className={styles.id}>
            <a className={styles.link} href={hrefFor({ name: 'vuln-detail', id: entry.id, severity })}>
              {vulnName(entry)}
            </a>
          </Heading>
          <p className={styles.product}>
            {entry.product}
            {entry.vendor !== '' ? `(${entry.vendor})` : ''}
          </p>
          {/* 訳があるときは、原文(英日の翻訳の元)に lang="en" を付ける */}
          <p className={styles.summary} lang={entry.title !== '' && entry.titleJa !== undefined ? 'en' : undefined}>
            {entry.title}
          </p>
          {/* 原文の直下に訳を1行で(design_spec v3.9 の 4-4)。リンクの外。訳が無ければ何も出さない */}
          <TranslationLine original={entry.title} translation={entry.titleJa} />
        </div>
        <div className={styles.score} data-sev={entry.severity === '' ? 'none' : entry.severity}>
          <strong>{formatCvss(entry.cvss)}</strong>
          <span>CVSS</span>
        </div>
      </div>
      {entry.status !== '' ? (
        <div className={styles.tags}>
          <span className={styles.tag}>{entry.status}</span>
        </div>
      ) : null}
    </li>
  )
}
