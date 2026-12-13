// 左メニュー(1101px 以上):ジャンル(トップ + ジャンル)、公式情報(公式のお知らせ、脆弱性)、自分用(保存、バックナンバー)
import { hrefFor, type Route } from '../app/router.ts'
import { formatNewCount } from '../data/feedSeen.ts'
import type { Genre } from '../data/types.ts'
import { Icon, type IconName } from './Icon.tsx'
import styles from './Sidebar.module.css'

interface SidebarProps {
  route: Route
  genres: readonly Genre[]
  vulnCount: number | undefined
  savedCount: number
  /** 公式のお知らせ・脆弱性の新着の件数(詳細設計 5.12.3)。0 なら印を出さない */
  newFeedCount?: number
  newVulnCount?: number
}

/** いまの画面がこのメニューに当たるか */
export function isCurrent(route: Route, target: Route): boolean {
  switch (target.name) {
    case 'home':
      return route.name === 'home'
    case 'genre':
      return route.name === 'genre' && route.id === target.id
    case 'feed':
      return route.name === 'feed'
    case 'vuln':
      return route.name === 'vuln' || route.name === 'vuln-detail'
    case 'saved':
      return route.name === 'saved'
    default:
      return route.name === target.name
  }
}

interface NavLinkProps {
  route: Route
  target: Route
  label: string
  icon?: IconName
  count?: number
  /** 新着の件数。1 以上のときだけ「新着 N」を出す */
  fresh?: number
}

function NavLink({ route, target, label, icon, count, fresh }: NavLinkProps) {
  const current = isCurrent(route, target)
  return (
    <a className={current ? styles.linkOn : styles.link} href={hrefFor(target)} aria-current={current ? 'page' : undefined}>
      {icon !== undefined ? <Icon name={icon} /> : null}
      {label}
      {/* 新着の件数は小さな札(スマホの下のメニューと同じ)。読み上げには「新着」を添える */}
      {fresh !== undefined && fresh > 0 ? (
        <span className={styles.fresh}>
          <span className="visually-hidden">新着</span>
          {formatNewCount(fresh)}
        </span>
      ) : null}
      {count !== undefined ? <span className={styles.count}>{count}</span> : null}
    </a>
  )
}

export function Sidebar({ route, genres, vulnCount, savedCount, newFeedCount = 0, newVulnCount = 0 }: SidebarProps) {
  return (
    <aside className={styles.sidebar}>
      <p className={styles.groupLabel} id="side-genres">
        GENRES
      </p>
      <nav className={styles.group} aria-labelledby="side-genres">
        <NavLink route={route} target={{ name: 'home' }} label="トップ" />
        {genres.map((genre) => (
          <NavLink key={genre.id} route={route} target={{ name: 'genre', id: genre.id, kind: 'all' }} label={genre.label} />
        ))}
      </nav>
      <p className={styles.groupLabel} id="side-official">
        OFFICIAL
      </p>
      <nav className={styles.group} aria-labelledby="side-official">
        <NavLink route={route} target={{ name: 'feed', kind: 'all' }} label="公式のお知らせ" icon="feed" fresh={newFeedCount} />
        <NavLink route={route} target={{ name: 'vuln', severity: 'all' }} label="脆弱性" icon="shield" count={vulnCount} fresh={newVulnCount} />
      </nav>
      <p className={styles.groupLabel} id="side-mine">
        LIBRARY
      </p>
      <nav className={styles.group} aria-labelledby="side-mine">
        <NavLink route={route} target={{ name: 'saved' }} label="保存" icon="bookmark" count={savedCount} />
        {/* 日付なしで開き、最新の過去日に置き換える(詳細設計 5.4.3。スマホの下のメニューには足さない) */}
        <NavLink route={route} target={{ name: 'archive', date: null }} label="バックナンバー" icon="calendar" />
      </nav>
    </aside>
  )
}
