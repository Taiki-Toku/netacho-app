// 画面(または同じ画面の中の区分)が出たときに、その見出しへフォーカスを移す。
// メニューのリンクで移ると押したリンクが消え、フォーカスが行き先を失うため。読み上げは新しい見出しから始まる
// (2026-12-12 Codex とのデザイン会議)。見出しには tabIndex={-1} を付けておく。
// 開いた直後(URL を直接開いた・再読み込み)は動かさない。まだ何も操作していないのに見出しに枠が出るため。
// アプリの中で画面が変わった(hashchange)あとだけ移す。スクロールは動かさない(読んでいた位置は useScrollMemory が戻す)
import { useEffect, useRef } from 'react'

let navigated = false
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    navigated = true
  })
}

export function useFocusOnShow<T extends HTMLElement>(key: string) {
  const ref = useRef<T>(null)
  useEffect(() => {
    const element = ref.current
    if (!navigated || element === null) return
    // 見出しそのものか、中にある最初の h1(区分ごとに画面の部品が変わるとき)
    const target = element instanceof HTMLHeadingElement ? element : element.querySelector<HTMLElement>('h1')
    target?.focus({ preventScroll: true })
  }, [key])
  return ref
}
