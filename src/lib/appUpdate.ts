// アプリの更新の案内(FUT-05。詳細設計 10章)。Service Worker を使わないので、開いたままの画面(iPhone のホーム画面のアプリなど)は
// 古い版のまま残る。表示に戻ったときに、配信中の版(ビルドが出力する version.json)と自分の版(__APP_COMMIT__)を比べ、違えば案内する。
// 読み込み直すかどうかは利用者が決める(読んでいる途中で勝手に変えない)。
import { useEffect, useRef, useState } from 'react'

/** 版の問い合わせの間をあける(表示に戻るたびに通信しない) */
export const CHECK_INTERVAL_MS = 10 * 60 * 1000
const COMMIT_PATTERN = /^[0-9a-f]{7}$/

/** version.json の中身から版を取り出す。形が違えば null(案内しない) */
export function commitOf(json: unknown): string | null {
  if (typeof json !== 'object' || json === null) return null
  const commit = (json as Record<string, unknown>).commit
  return typeof commit === 'string' && COMMIT_PATTERN.test(commit) ? commit : null
}

/**
 * 配信中の版が自分と違えば true。手元のビルド(local)・通信の失敗・形の違いは false(案内しない側に倒す)。
 * fetchJson は試験で差し替える
 */
export async function isUpdateAvailable(current: string, fetchJson: () => Promise<unknown>): Promise<boolean> {
  if (!COMMIT_PATTERN.test(current)) return false
  try {
    const served = commitOf(await fetchJson())
    return served !== null && served !== current
  } catch {
    return false
  }
}

function fetchVersion(): Promise<unknown> {
  // 同じ場所(index.html と同じフォルダー)の version.json。キャッシュを使わない
  return fetch('./version.json', { cache: 'no-store' }).then((response) => (response.ok ? (response.json() as Promise<unknown>) : null))
}

/** 新しい版があれば true になる。表示に戻ったとき(visibilitychange・pageshow の persisted)に、10 分に1回まで確かめる */
export function useAppUpdate(current: string = __APP_COMMIT__, fetchJson: () => Promise<unknown> = fetchVersion, now: () => number = Date.now): boolean {
  const [available, setAvailable] = useState(false)
  const lastCheck = useRef(now())
  useEffect(() => {
    let alive = true
    function check() {
      if (available || now() - lastCheck.current < CHECK_INTERVAL_MS) return
      lastCheck.current = now()
      void isUpdateAvailable(current, fetchJson).then((value) => {
        if (alive && value) setAvailable(true)
      })
    }
    function handleVisibility() {
      if (document.visibilityState === 'visible') check()
    }
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) check()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('pageshow', handlePageShow)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('pageshow', handlePageShow)
    }
  }, [available, current, fetchJson, now])
  return available
}
