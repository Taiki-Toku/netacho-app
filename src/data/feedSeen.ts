// 公式情報を前に見た時刻(「新着」の印のため。詳細設計 5.12.3)。端末の中(localStorage)だけに持ち、DB には書かない。
// お知らせと脆弱性は別々に持つ(片方の画面を開いても、もう片方の新着は消さない)。
// 置き場は保存(userStore の nodal-user)と分ける:形が違い、「すべて削除」の対象(保存と前の版の評価・メモ)でもないため
import { createContext, useContext, useSyncExternalStore } from 'react'
import type { Route } from '../app/router.ts'

export type SeenGroup = 'feed' | 'vuln'

/** 群ごとの、前に見た時刻(ISO 8601)。まだ一度も見ていなければ null */
export type FeedSeenState = Readonly<Record<SeenGroup, string | null>>

export interface FeedSeenStore {
  getState: () => FeedSeenState
  subscribe: (listener: () => void) => () => void
  /** その群を見た時刻を書く */
  markSeen: (group: SeenGroup, at: string) => void
  /** 端末の記録を消す(ログアウトのとき。ASVS V14.3.1、詳細設計 7.4) */
  clear: () => void
}

const STORAGE_KEY = 'nodal-feed-seen'
const EMPTY: FeedSeenState = { feed: null, vuln: null }

/** 読める日時の文字列だけを通す。それ以外は null(新着を数えない) */
function asTime(value: unknown): string | null {
  return typeof value === 'string' && value !== '' && !Number.isNaN(Date.parse(value)) ? value : null
}

/** 保存してあった JSON を形に合わせて読む。壊れていたら空から始める(例外は投げない) */
function parseState(raw: string | null): FeedSeenState {
  if (raw === null) return EMPTY
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return EMPTY
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return EMPTY
  const record = value as Record<string, unknown>
  return { feed: asTime(record.feed), vuln: asTime(record.vuln) }
}

/** いまの画面が、どの群の一覧・詳細か。公式情報の画面でなければ null */
export function seenGroupOf(route: Route): SeenGroup | null {
  switch (route.name) {
    case 'feed':
      return 'feed'
    case 'vuln':
    case 'vuln-detail':
      return 'vuln'
    default:
      return null
  }
}

/** 件数の表示。100 以上は「99+」 */
export function formatNewCount(count: number): string {
  return count > 99 ? '99+' : String(count)
}

/** localStorage が使えない環境(無効化、容量切れ)でも落ちないよう、読み書きは try で包む */
export function createLocalFeedSeenStore(storage: Storage | null): FeedSeenStore {
  let state: FeedSeenState = EMPTY
  try {
    state = parseState(storage?.getItem(STORAGE_KEY) ?? null)
  } catch {
    state = EMPTY
  }
  const listeners = new Set<() => void>()

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    markSeen(group, at) {
      if (asTime(at) === null || state[group] === at) return
      state = { ...state, [group]: at }
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify(state))
      } catch {
        // 書けなくても、画面の中では反映しておく
      }
      for (const listener of listeners) listener()
    },
    clear() {
      state = EMPTY
      try {
        storage?.removeItem(STORAGE_KEY)
      } catch {
        // 消せなくても、画面の中では空にしておく
      }
      for (const listener of listeners) listener()
    },
  }
}

function defaultStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** アプリで使う既定の置き場(端末の localStorage) */
export function createDefaultFeedSeenStore(): FeedSeenStore {
  return createLocalFeedSeenStore(defaultStorage())
}

const FeedSeenContext = createContext<FeedSeenStore | null>(null)
export const FeedSeenProvider = FeedSeenContext.Provider

export function useFeedSeenStore(): FeedSeenStore {
  const store = useContext(FeedSeenContext)
  if (store === null) throw new Error('FeedSeenProvider の中で使ってください')
  return store
}

/** 前に見た時刻の、現在の状態。変わると再描画される */
export function useFeedSeen(): FeedSeenState {
  const store = useFeedSeenStore()
  return useSyncExternalStore(store.subscribe, store.getState, store.getState)
}
