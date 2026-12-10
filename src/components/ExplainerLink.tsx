// 公式フィードの1件から、それを解説した翌朝のニュースへ移るリンク(詳細設計 5.12.2)。
// 移り先はアプリの中の記事の詳細(#/item/<id>)だけで、外の URL は作らない。見出しは文字として出す
import { hrefFor } from '../app/router.ts'
import type { Item } from '../data/types.ts'
import styles from './ExplainerLink.module.css'

interface ExplainerLinkProps {
  /** 解説の記事。無ければ、fallback を渡したときだけその文を出す */
  item: Item | undefined
  /** 記事が無いときの文(詳細の画面だけ) */
  fallback?: string
}

export function ExplainerLink({ item, fallback }: ExplainerLinkProps) {
  if (item === undefined) return fallback === undefined ? null : <p className={styles.none}>{fallback}</p>
  return (
    <p className={styles.wrap}>
      <a className={styles.link} href={hrefFor({ name: 'item', id: item.id })}>
        <span className={styles.label}>ニュースの解説</span>
        <span className={styles.title}>{item.title !== '' ? item.title : '記事を読む'}</span>
      </a>
    </p>
  )
}
