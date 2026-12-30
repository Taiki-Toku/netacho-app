// 戻ったら元の位置へ(詳細設計 5.7.3)。
// - 位置を持つ画面(keepsPosition。一覧と、設定へ移る前の画面)を離れるとき(hashchange)に、離れた URL のハッシュ全体ごとに、離れる直前の scrollY を覚える(メモリだけ。最大 50 件、古いものから捨てる)
// - 画面の種類(screenKey)が変わったら、描画の後に、位置を持つ画面(一覧と、設定から戻った画面)なら覚えた位置へ、覚えていない・それ以外(詳細へ進んだ・設定)なら先頭へ移す。
//   絞り込みの変更(screenKey が変わらない。replaceRoute もここに入る)では動かさない
// - データの読み込み中は移さず、読めた後に移す。ページが短くなっていたら、ブラウザーが届く所まで(scrollTo は端で止まる)
// - history.scrollRestoration = 'manual'(ブラウザーの自動の戻しと二重にしない)
// - popstate で上のバーより下の最初の行を控え、直後の hashchange で位置と一緒に保存する。
//   戻った後の6フレームは遅延描画によるずれを直し、操作があれば止める。
import { useEffect, useRef, useState } from 'react'

/** 覚えておく件数の上限 */
export const SCROLL_MEMORY_LIMIT = 50

interface RowAnchor {
  index: number
  href: string
  top: number
}

/** 上限を越えたら古い位置から行の控えごと捨てる */
export class ScrollMemory {
  private readonly positions = new Map<string, { y: number; anchor: RowAnchor | undefined }>()

  constructor(private readonly limit = SCROLL_MEMORY_LIMIT) {}

  remember(hash: string, y: number, anchor?: RowAnchor) {
    // 覚え直したものは新しい側へ移す(Map は入れた順を保つ)
    this.positions.delete(hash)
    this.positions.set(hash, { y, anchor })
    while (this.positions.size > this.limit) {
      const oldest = this.positions.keys().next()
      if (oldest.done === true) break
      this.positions.delete(oldest.value)
    }
  }

  recall(hash: string): number | undefined {
    return this.positions.get(hash)?.y
  }

  recallAnchor(hash: string) {
    return this.positions.get(hash)?.anchor
  }

  get size(): number {
    return this.positions.size
  }
}

function firstHref(row: Element) {
  return row.querySelector('a[href]')?.getAttribute('href')
}

function visibleAnchor(): RowAnchor | undefined {
  const barBottom = Math.max(0, document.querySelector('header')?.getBoundingClientRect().bottom ?? 0)
  for (const [index, row] of document.querySelectorAll('main li').entries()) {
    const { top, bottom } = row.getBoundingClientRect()
    if (top < barBottom || top >= window.innerHeight || bottom <= top) continue
    const href = firstHref(row)
    if (href) return { index, href, top }
  }
}

function alignRow(anchor: RowAnchor) {
  const rows = document.querySelectorAll('main li')
  const indexed = rows[anchor.index]
  const row = indexed && firstHref(indexed) === anchor.href
    ? indexed
    : Array.from(rows).find((candidate) => firstHref(candidate) === anchor.href)
  if (row) return trackRow(row, anchor.top)
}

function trackRow(row: Element, top: number) {
  const controller = new AbortController()
  let remaining = 6
  let frame = requestAnimationFrame(adjust)
  function stop() {
    cancelAnimationFrame(frame)
    controller.abort()
  }
  function adjust() {
    if (!row.isConnected) return stop()
    const delta = row.getBoundingClientRect().top - top
    if (Math.abs(delta) > 1) window.scrollBy(0, delta)
    remaining -= 1
    if (remaining === 0) return stop()
    frame = requestAnimationFrame(adjust)
  }
  for (const event of ['pointerdown', 'touchstart', 'wheel', 'keydown', 'popstate', 'hashchange']) {
    window.addEventListener(event, stop, { capture: true, passive: true, signal: controller.signal })
  }
  return stop
}

function hashOf(url: string): string {
  try {
    return new URL(url).hash
  } catch {
    return ''
  }
}

interface ScrollMemoryOptions {
  /** 画面の種類の鍵(router の screenKey)。変わったときだけ位置を移す */
  screenKey: string
  /** データを読めているか。読めるまでは移さない */
  ready: boolean
  /**
   * その画面の位置を覚える・戻すか。hash はその画面、other は相手の画面
   * (離れるときは移る先、来たときは来る前の画面。最初の表示では '')
   */
  restoreFocus?: (hash: string, previous: string) => void
  keepsPosition: (hash: string, other: string) => boolean
}

export function useScrollMemory({ screenKey, ready, keepsPosition, restoreFocus }: ScrollMemoryOptions) {
  // 画面(App)ごとに1つ。作り直さない
  const [memory] = useState(() => new ScrollMemory())
  // 最後に位置を移した画面の鍵(同じ画面で読み込みをやり直したときに、もう一度移さない)
  const applied = useRef<string | null>(null)
  const keepsPositionRef = useRef(keepsPosition)
  useEffect(() => {
    keepsPositionRef.current = keepsPosition
  }, [keepsPosition])
  // 今の画面に来る前の画面のハッシュ(最後の hashchange の oldURL)
  const cameFrom = useRef('')

  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual'
    // 前の画面での位置は、scroll のたびに控えておいた値を使う。hashchange の時点の window.scrollY は使わない
    // (ルーターの hashchange の処理が先に動き、React が次の画面を描いて scrollTo したり、短くなったページで位置が切り詰められたりした後のことがあるため。
    //  scroll のイベントは次の描画の時に届くので、この控えはまだ前の画面の位置のまま)
    let lastY = window.scrollY
    function handleScroll() {
      lastY = window.scrollY
    }
    let pending: RowAnchor | undefined
    function handlePopState() {
      pending = lastY > 0 ? visibleAnchor() : undefined
    }
    function handleHashChange(event: HashChangeEvent) {
      const hash = hashOf(event.oldURL)
      cameFrom.current = hash
      if (keepsPositionRef.current(hash, hashOf(event.newURL))) memory.remember(hash, lastY, pending)
      pending = undefined
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    // capture:同じ window に付いたルーターの処理より先に受ける
    window.addEventListener('popstate', handlePopState, true)
    window.addEventListener('hashchange', handleHashChange, { capture: true })
    return () => {
      window.removeEventListener('popstate', handlePopState, true)
      window.removeEventListener('scroll', handleScroll)
      window.removeEventListener('hashchange', handleHashChange, { capture: true })
    }
  }, [memory])

  useEffect(() => {
    if (!ready || applied.current === screenKey) return
    applied.current = screenKey
    const hash = window.location.hash
    const y = keepsPositionRef.current(hash, cameFrom.current) ? (memory.recall(hash) ?? 0) : 0
    window.scrollTo(0, y)
    restoreFocus?.(hash, cameFrom.current)
    const anchor = y > 0 ? memory.recallAnchor(hash) : undefined
    if (anchor) return alignRow(anchor)
  }, [memory, screenKey, ready, restoreFocus])
}
