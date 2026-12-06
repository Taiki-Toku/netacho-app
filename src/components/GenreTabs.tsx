// スマホ(767px 以下)の、横に流れるジャンルのタブ。トップ + ジャンル
// 一覧を左右にスワイプして隣のタブへ移るときの並び(neighborTabs)もここで決める(K-082)
import { useEffect, useRef } from 'react'
import { hrefFor, type Route } from '../app/router.ts'
import type { Genre } from '../data/types.ts'
import { isCurrent } from './Sidebar.tsx'
import styles from './GenreTabs.module.css'

interface GenreTabsProps {
  route: Route
  genres: readonly Genre[]
}

interface TabTarget {
  route: Route
  label: string
}

/** タブの並び:トップ、ジャンル(表の順) */
export function tabTargets(genres: readonly Genre[]): TabTarget[] {
  const targets: TabTarget[] = [{ route: { name: 'home' }, label: 'トップ' }]
  for (const genre of genres) targets.push({ route: { name: 'genre', id: genre.id, kind: 'all' }, label: genre.label })
  return targets
}

/** 今のタブの前後のタブ。タブの画面(トップ・ジャンル)でないとき、端のときは null */
export function neighborTabs(route: Route, genres: readonly Genre[]): { prev: Route | null; next: Route | null } {
  const targets = tabTargets(genres)
  const index = targets.findIndex((target) => isCurrent(route, target.route))
  if (index < 0) return { prev: null, next: null }
  return { prev: targets[index - 1]?.route ?? null, next: targets[index + 1]?.route ?? null }
}

export function GenreTabs({ route, genres }: GenreTabsProps) {
  const targets = tabTargets(genres)
  const navRef = useRef<HTMLElement>(null)
  const currentRef = useRef<HTMLAnchorElement>(null)

  // 選んだタブが帯の外にあれば、帯を横に動かして見せる(スワイプで移ったとき。帯の中だけ動かし、ページは縦に動かさない)
  useEffect(() => {
    const nav = navRef.current
    const current = currentRef.current
    if (nav === null || current === null) return
    const left = current.offsetLeft
    const right = left + current.offsetWidth
    if (left >= nav.scrollLeft && right <= nav.scrollLeft + nav.clientWidth) return
    nav.scrollLeft = Math.max(0, left - (nav.clientWidth - current.offsetWidth) / 2)
  }, [route, genres])

  return (
    <nav ref={navRef} className={styles.tabs} aria-label="ジャンルのタブ">
      {targets.map((target) => {
        const current = isCurrent(route, target.route)
        return (
          <a
            key={target.label}
            ref={current ? currentRef : undefined}
            className={current ? styles.tabOn : styles.tab}
            href={hrefFor(target.route)}
            aria-current={current ? 'page' : undefined}
          >
            {target.label}
          </a>
        )
      })}
    </nav>
  )
}
