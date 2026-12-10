// 一覧の行の「新着」の印(詳細設計 5.12.3)。色だけに頼らず文字で出す
import styles from './NewMark.module.css'

export function NewMark() {
  return <span className={styles.mark}>新着</span>
}
