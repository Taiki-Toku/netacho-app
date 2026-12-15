// URL のハッシュ(#/...)で画面を切り替える小さなルーター。
// 依存パッケージを増やさないため自前で持つ(docs/adr/002-app-structure.md)。
// 画面の状態(どのジャンル、どの絞り込み、検索語)を URL に持たせ、再読み込み・戻る・共有で同じ表示に戻れるようにする(仕様 7 章)。
import { useMemo, useSyncExternalStore } from 'react'
import type { NeighborsFrom } from '../data/queries.ts'
import { FEED_KINDS, SEVERITIES, type FeedKind, type Severity } from '../data/types.ts'
import { isCalendarDate } from '../lib/format.ts'

/** 公式のお知らせの絞り込み。all はすべて */
export type FeedFilter = 'all' | FeedKind
/** 脆弱性の絞り込み。all はすべて */
export type SeverityFilter = 'all' | Exclude<Severity, ''>

/** 詳細をどの一覧から開いたか(ジャンル・保存・バックナンバー・さがす)。前後のニュースと戻り先をその一覧で決める(仕様 4 章 5) */
export type ItemFrom = NeighborsFrom

export type Route =
  | { name: 'home' }
  | { name: 'genre'; id: string; kind: FeedFilter }
  | { name: 'feed'; kind: FeedFilter }
  | { name: 'vuln'; severity: SeverityFilter }
  /**
   * 脆弱性の詳細。severity は一覧で絞っていた深刻度(URL の ?sev=。前後の移り先と戻り先をその絞りの中で決める)。
   * 無ければ「すべて」(item の from と同じく、「すべて」のときは鍵ごと付けない。トップ・さがすから開いたとき)
   */
  | { name: 'vuln-detail'; id: string; severity?: SeverityFilter }
  | { name: 'item'; id: string; from?: ItemFrom }
  | { name: 'saved' }
  /** バックナンバー。date は配信日。null は日付なし(#/archive)、'' は形の違う・暦に無い日付(空の状態を出す) */
  | { name: 'archive'; date: string | null }
  | { name: 'search'; q: string }
  /** 系譜タイムライン(FUT-04、詳細設計 11章)。tag はタグの文字そのまま(大文字・小文字は区別しない) */
  | { name: 'timeline'; tag: string }
  /** 週刊のまとめ(FUT-04、詳細設計 12章)。end は週の最後の配信日。null は日付なし(最新の配信日)、'' は形の違う日付 */
  | { name: 'weekly'; end: string | null }
  /** 設定(アプリの設定) */
  | { name: 'settings' }
  /** 使い方(招待された人向けのヘルプ) */
  | { name: 'help' }
  /** アカウント(ログイン中だけ。詳細設計 9.3):Profile、Security(ログインとセキュリティ)と、その中のパスワードの再設定・認証アプリの登録、Invites(オーナーだけ) */
  | { name: 'account'; page: AccountPage }

/** invites はオーナーだけ(招待。docs/design-review/2026-12-13-invite.md) */
export type AccountPage = 'profile' | 'security' | 'password' | 'authenticator' | 'invites'

const HOME: Route = { name: 'home' }

function asFeedFilter(value: string | null): FeedFilter {
  // 脆弱性は別の画面なので、お知らせの絞り込みには出てこない。知らない値は「すべて」
  return value !== null && value !== 'vuln' && (FEED_KINDS as readonly string[]).includes(value) ? (value as FeedKind) : 'all'
}

function asSeverityFilter(value: string | null): SeverityFilter {
  return value !== null && value !== '' && (SEVERITIES as readonly string[]).includes(value) ? (value as SeverityFilter) : 'all'
}

/** from=genre:<id> / from=saved / from=archive:<YYYY-MM-DD> / from=search:<検索語> を読む。形が違う・知らない値は undefined(from なし) */
function asItemFrom(value: string | null): ItemFrom | undefined {
  if (value === 'saved') return { kind: 'saved' }
  if (value?.startsWith('search:') === true) {
    // 検索語は #/search?q= と同じく前後の空白を除く。空なら from なし
    const q = value.slice('search:'.length).trim()
    return q !== '' ? { kind: 'search', q } : undefined
  }
  if (value?.startsWith('archive:') === true) {
    const date = value.slice('archive:'.length)
    // 暦に実在する日付だけ。それ以外は from なし(詳細設計 5.4.3)
    return isCalendarDate(date) ? { kind: 'archive', date } : undefined
  }
  if (value?.startsWith('genre:') === true) {
    const id = value.slice('genre:'.length)
    if (id !== '') return { kind: 'genre', id }
  }
  return undefined
}

function fromParam(from: ItemFrom): string {
  switch (from.kind) {
    case 'saved':
      return 'saved'
    case 'archive':
      return `archive:${from.date}`
    case 'genre':
      return `genre:${from.id}`
    case 'search':
      return `search:${from.q}`
  }
}

/** #/archive/<x> の x を読む。無ければ null(最新の過去日に置き換える)、暦に無い・形が違う日付は ''(空の状態) */
function asArchiveDate(value: string | undefined): string | null {
  if (value === undefined) return null
  return isCalendarDate(value) ? value : ''
}

/** "#/genre/product?kind=release" のようなハッシュを Route にする。読めないものはトップ(ホーム)に落とす */
export function parseHash(hash: string): Route {
  const withoutMark = hash.replace(/^#/, '')
  const queryStart = withoutMark.indexOf('?')
  const path = queryStart === -1 ? withoutMark : withoutMark.slice(0, queryStart)
  const query = new URLSearchParams(queryStart === -1 ? '' : withoutMark.slice(queryStart + 1))
  let parts: string[]
  try {
    parts = path
      .split('/')
      .filter((part) => part !== '')
      .map((part) => decodeURIComponent(part))
  } catch {
    return HOME
  }
  const [head, second] = parts
  switch (head) {
    case undefined:
    case 'home':
    case 'today': // 旧アドレス。URL は redirectLegacyHash で #/home に置き換える
      return HOME
    case 'genre':
      return second !== undefined ? { name: 'genre', id: second, kind: asFeedFilter(query.get('kind')) } : HOME
    case 'feed':
      return { name: 'feed', kind: asFeedFilter(query.get('kind')) }
    case 'vuln': {
      // 形の違う sev は「すべて」
      const severity = asSeverityFilter(query.get('sev'))
      if (second === undefined) return { name: 'vuln', severity }
      return severity === 'all' ? { name: 'vuln-detail', id: second } : { name: 'vuln-detail', id: second, severity }
    }
    case 'item': {
      if (second === undefined) return HOME
      const from = asItemFrom(query.get('from'))
      // from が無いときは鍵ごと付けない(今までの Route と同じ形にする)
      return from === undefined ? { name: 'item', id: second } : { name: 'item', id: second, from }
    }
    case 'saved':
      return { name: 'saved' }
    case 'archive':
      return { name: 'archive', date: asArchiveDate(second) }
    case 'search':
      return { name: 'search', q: (query.get('q') ?? '').trim() }
    case 'timeline':
      return { name: 'timeline', tag: (query.get('tag') ?? '').trim() }
    case 'weekly':
      return { name: 'weekly', end: asArchiveDate(second) }
    case 'account':
      return { name: 'account', page: asAccountPage(second, parts[2]) }
    case 'help':
      return { name: 'help' }
    case 'settings':
      // 前の版の #/settings/security… は、アカウントの同じページへ(ブックマーク・開いたままの画面のため)
      return second === 'security' ? { name: 'account', page: asAccountPage(second, parts[2]) } : { name: 'settings' }
    default:
      return HOME
  }
}

function asAccountPage(second: string | undefined, third: string | undefined): AccountPage {
  if (second === 'invites') return 'invites'
  if (second !== 'security') return 'profile'
  return third === 'password' || third === 'authenticator' ? third : 'security'
}

function withQuery(path: string, params: Record<string, string>): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== '' && value !== 'all') query.set(key, value)
  const text = query.toString()
  return text === '' ? path : `${path}?${text}`
}

export function hrefFor(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/home'
    case 'genre':
      return withQuery(`#/genre/${encodeURIComponent(route.id)}`, { kind: route.kind })
    case 'feed':
      return withQuery('#/feed', { kind: route.kind })
    case 'vuln':
      return withQuery('#/vuln', { sev: route.severity })
    case 'vuln-detail':
      return withQuery(`#/vuln/${encodeURIComponent(route.id)}`, { sev: route.severity ?? 'all' })
    case 'item':
      return withQuery(`#/item/${encodeURIComponent(route.id)}`, route.from === undefined ? {} : { from: fromParam(route.from) })
    case 'saved':
      return '#/saved'
    case 'archive':
      // date は parseHash を通った値(実在する日付・''・null)だけ。'' と null は日付なしのアドレス
      return route.date === null || route.date === '' ? '#/archive' : `#/archive/${encodeURIComponent(route.date)}`
    case 'search':
      return withQuery('#/search', { q: route.q })
    case 'timeline':
      return withQuery('#/timeline', { tag: route.tag })
    case 'weekly':
      return route.end === null || route.end === '' ? '#/weekly' : `#/weekly/${encodeURIComponent(route.end)}`
    case 'settings':
      return '#/settings'
    case 'help':
      return '#/help'
    case 'account':
      switch (route.page) {
        case 'profile':
          return '#/account'
        case 'invites':
          return '#/account/invites'
        case 'security':
          return '#/account/security'
        case 'password':
        case 'authenticator':
          return `#/account/security/${route.page}`
      }
  }
}

/** 画面を切り替える(履歴に残る。「戻る」で前の表示に戻れる) */
export function navigate(route: Route) {
  window.location.hash = hrefFor(route)
}

/** 画面の「種類」を表す鍵。これが変わったときだけ先頭にスクロールする(絞り込みの変更ではしない) */
export function screenKey(route: Route): string {
  switch (route.name) {
    case 'genre':
    case 'item':
    case 'vuln-detail':
      return `${route.name}:${route.id}`
    case 'search':
      return `search:${route.q}`
    case 'timeline':
      return `timeline:${route.tag}`
    case 'settings':
    case 'help':
      return route.name
    case 'account':
      return `account:${route.page}`
    default:
      return route.name
  }
}

/**
 * 旧アドレス #/today を #/home に転送する。転送したら true。
 * 履歴に積まずに置き換える(積むと「戻る」で #/today に戻り、また転送されて先へ戻れなくなる)。
 * replaceState は hashchange を起こさないので、呼んだ側が画面に知らせる
 */
export function redirectLegacyHash(): boolean {
  if (!/^#\/today(?:[/?]|$)/.test(window.location.hash)) return false
  window.history.replaceState(window.history.state, '', hrefFor({ name: 'home' }))
  return true
}

/** 設定の画面の履歴の項目に、開く前の画面のハッシュを持たせる鍵(history.state の中) */
const SETTINGS_FROM_KEY = 'nodalSettingsFrom'

function isStateRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 設定の画面に移ったとき(hashchange)、その履歴の項目に、移る前の画面のハッシュを書き込む。
 * 設定の「戻る」はこれを見て、最後に見ていた画面へ戻る(トップ固定にしない)。
 * 戻る/進むで設定の項目に来たときは、項目に書いた値(作ったときの前の画面)をそのまま使い、上書きしない。
 * 再読み込みしても history.state は残るので、同じ戻り先を使える。
 * 置き換えるのは今の項目の state だけで、URL は変えない(hashchange は起きない)
 */
export function rememberSettingsOrigin(oldUrl: string, newUrl: string) {
  // 届いた知らせが今の項目への移動のときだけ(続けて移ったとき、前の移動の知らせが遅れて届くことがあるため)
  if (newUrl !== window.location.href || !isSettingsLike(parseHash(window.location.hash))) return
  const state: unknown = window.history.state
  if (isStateRecord(state) && typeof state[SETTINGS_FROM_KEY] === 'string') return
  let oldHash: string
  try {
    oldHash = new URL(oldUrl).hash
  } catch {
    return
  }
  if (isSettingsLike(parseHash(oldHash))) return
  window.history.replaceState({ ...(isStateRecord(state) ? state : {}), [SETTINGS_FROM_KEY]: oldHash }, '', window.location.href)
}

/**
 * 今の履歴の項目(設定の画面)に書いた、移る前の画面。無ければ null(設定を直接開いた・ブックマークから開いたなど)。
 * 値はアプリが自分で書いたハッシュだが、parseHash → Route にしてから使う(読めないものはトップになる)
 */
export function settingsOrigin(): Route | null {
  const state: unknown = window.history.state
  if (!isStateRecord(state)) return null
  const from = state[SETTINGS_FROM_KEY]
  if (typeof from !== 'string') return null
  const route = parseHash(from)
  return isSettingsLike(route) ? null : route
}

/** 設定・アカウント・使い方:戻り先(前に見ていた画面)を覚える側の画面 */
export function isSettingsLike(route: Route): boolean {
  return route.name === 'settings' || route.name === 'account' || route.name === 'help'
}

/** replaceRoute で URL を変えたことを useRoute に知らせる先(replaceState は hashchange を起こさないため) */
const replaceListeners = new Set<() => void>()

/**
 * 今の履歴の項目を置き換えて画面を切り替える(履歴に積まない)。
 * #/archive を最新の過去日に置き換えるときに使う(積むと「戻る」で #/archive に戻り、また置き換わって先へ戻れなくなる)
 */
export function replaceRoute(route: Route) {
  window.history.replaceState(window.history.state, '', hrefFor(route))
  for (const listener of replaceListeners) listener()
}

function subscribe(onChange: () => void): () => void {
  function handle(event: HashChangeEvent) {
    redirectLegacyHash()
    rememberSettingsOrigin(event.oldURL, event.newURL)
    onChange()
  }
  window.addEventListener('hashchange', handle)
  replaceListeners.add(onChange)
  // 最初の表示が #/today のとき(ブックマークなど)
  if (redirectLegacyHash()) onChange()
  return () => {
    window.removeEventListener('hashchange', handle)
    replaceListeners.delete(onChange)
  }
}

function getHash(): string {
  return window.location.hash
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, getHash, () => '')
  return useMemo(() => parseHash(hash), [hash])
}
