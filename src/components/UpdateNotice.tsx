// 新しい版の案内(FUT-05、詳細設計 10章)。本文の上に1行のテロップで出し、押すと読み込み直す
import styles from './UpdateNotice.module.css'

export function UpdateNotice({ onReload = () => { window.location.reload() } }: { onReload?: () => void }) {
  return (
    <div className={styles.notice} role="status">
      <span>新しい版があります。</span>
      <button type="button" className={styles.button} onClick={onReload}>
        読み込み直す
      </button>
    </div>
  )
}
