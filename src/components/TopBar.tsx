// 上のバー:印と名前(ホームへのリンク)、日付、さがす(欄と候補は SearchBox)、設定(歯車。仕様 4 章の 8)。
// ログイン中は歯車の代わりにアカウントのメニュー(ログインとセキュリティ・設定・ログアウト。詳細設計 9.3)
import type { Route } from '../app/router.ts'
import { hrefFor, isSettingsLike } from '../app/router.ts'
import { useAccount } from '../app/session.ts'
import type { LoadedData } from '../data/source.ts'
import { AccountMenu } from './AccountMenu.tsx'
import { BrandMark } from './BrandMark.tsx'
import { Icon } from './Icon.tsx'
import { SearchBox } from './SearchBox.tsx'
import styles from './TopBar.module.css'

interface TopBarProps {
  route: Route
  /** 「1月2日 金曜日」。データが無いうちは空 */
  dateLabel: string
  /** 検索の候補を作るため。読み込み中・通信エラーのときは null */
  data: LoadedData | null
}

export function TopBar({ route, dateLabel, data }: TopBarProps) {
  const account = useAccount()
  return (
    <header className={styles.topbar}>
      <a className={styles.brand} href={hrefFor({ name: 'home' })} aria-label="NODAL ホーム">
        <BrandMark />
        <span className={styles.brandName}>NODAL</span>
      </a>
      <div className={styles.right}>
        {dateLabel !== '' ? <span className={styles.date}>{dateLabel}</span> : null}
        <SearchBox route={route} data={data} />
        {account !== null ? (
          <AccountMenu account={account} route={route} />
        ) : (
          <a
            className={styles.settings}
            href={hrefFor({ name: 'settings' })}
            aria-label="設定"
            aria-current={isSettingsLike(route) ? 'page' : undefined}
          >
            <Icon name="gear" />
          </a>
        )}
      </div>
    </header>
  )
}
