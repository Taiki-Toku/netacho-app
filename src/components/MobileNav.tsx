// スマホ(767px 以下)の下のメニュー:ホーム / 公式情報 / 脆弱性 / 保存
import { hrefFor, type Route } from '../app/router.ts'
import { formatNewCount, type SeenGroup } from '../data/feedSeen.ts'
import { Icon, type IconName } from './Icon.tsx'
import { isCurrent } from './Sidebar.tsx'
import styles from './MobileNav.module.css'

const ITEMS: { label: string; icon: IconName; target: Route; group?: SeenGroup }[] = [
  { label: 'ホーム', icon: 'home', target: { name: 'home' } },
  { label: '公式情報', icon: 'feed', target: { name: 'feed', kind: 'all' }, group: 'feed' },
  { label: '脆弱性', icon: 'shield', target: { name: 'vuln', severity: 'all' }, group: 'vuln' },
  { label: '保存', icon: 'bookmark', target: { name: 'saved' } },
]

interface MobileNavProps {
  route: Route
  /** 公式情報・脆弱性の新着の件数(詳細設計 5.12.3)。0 なら印を出さない */
  newFeedCount?: number
  newVulnCount?: number
}

export function MobileNav({ route, newFeedCount = 0, newVulnCount = 0 }: MobileNavProps) {
  const freshOf = (group: SeenGroup | undefined) => (group === 'feed' ? newFeedCount : group === 'vuln' ? newVulnCount : 0)
  return (
    <nav className={styles.nav} aria-label="画面の切り替え">
      {ITEMS.map((item) => {
        const current = isCurrent(route, item.target)
        const fresh = freshOf(item.group)
        return (
          <a key={item.label} className={current ? styles.itemOn : styles.item} href={hrefFor(item.target)} aria-current={current ? 'page' : undefined}>
            <Icon name={item.icon} />
            <span>{item.label}</span>
            {/* 新着の件数。色だけに頼らず数を出し、読み上げには「新着」を添える */}
            {fresh > 0 ? (
              <span className={styles.fresh}>
                <span className="visually-hidden">新着</span>
                {formatNewCount(fresh)}
              </span>
            ) : null}
          </a>
        )
      })}
    </nav>
  )
}
