// 公式フィードの説明文(詳細設計 5.12.1):訳があれば「機械翻訳」の印を付けて訳を、無ければ原文を出す。どちらも無ければ何も出さない。
// 説明文も訳も外から来た信用しないデータ。React の標準の描画(文字として)だけで出し、リンクにしない。
// 一覧の行(clamp)は先頭の2行だけを見た目で出し(全文は DOM に残る)、詳細(full)は全文を改行のまま出す
import type { FeedEntry } from '../data/types.ts'
import styles from './FeedSummary.module.css'

/** 取得の側で訳すのは説明文の先頭 400 字だけ(詳細設計 3.13.3) */
export const TRANSLATED_SUMMARY_CHARS = 400

interface FeedSummaryProps {
  entry: FeedEntry
  variant: 'clamp' | 'full'
}

export function FeedSummary({ entry, variant }: FeedSummaryProps) {
  const className = variant === 'clamp' ? styles.clamp : styles.full
  if (entry.summaryJa !== undefined) {
    // 原文が訳した分より長いときは、詳細でだけ「先頭の一部の訳」と添える
    const partial = variant === 'full' && Array.from(entry.summary ?? '').length > TRANSLATED_SUMMARY_CHARS
    return (
      <>
        <p className={className} lang="ja">
          <span className={styles.label}>機械翻訳</span>
          {entry.summaryJa}
        </p>
        {partial ? <p className={styles.note}>説明の先頭の一部を訳しています。全文は情報源で読めます。</p> : null}
      </>
    )
  }
  if (entry.summary !== undefined) return <p className={className}>{entry.summary}</p>
  return null
}
