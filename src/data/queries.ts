// 読み込んだネタ・公式フィードの一覧から、画面が使う形に取り出す純粋な関数
import { ANNOUNCEMENT_KINDS } from './labels.ts'
import type { FeedEntry, FeedKind, Genre, Item, Severity } from './types.ts'

/** 最新の放送日(YYYY-MM-DD は文字列の比較で日付順になる) */
export function latestDate(items: readonly Item[]): string | null {
  let latest: string | null = null
  for (const item of items) {
    if (latest === null || item.date > latest) latest = item.date
  }
  return latest
}

/** その日のネタを番組の順番(order)に並べる。order が同じなら id 順 */
export function itemsOnDate(items: readonly Item[], date: string): Item[] {
  return items
    .filter((item) => item.date === date)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
}

/** 放送日の一覧(新しい順、重複なし) */
export function broadcastDates(items: readonly Item[]): string[] {
  return [...new Set(items.map((item) => item.date))].sort((a, b) => b.localeCompare(a))
}

export function findItem(items: readonly Item[], id: string): Item | null {
  return items.find((item) => item.id === id) ?? null
}

export interface Neighbors {
  /** 同じ放送日の進行表の中での位置(1 から) */
  position: number
  /** 同じ放送日の本数 */
  total: number
  prev: Item | null
  next: Item | null
}

/**
 * バックナンバーで選べる配信日(新しい順、重複なし)。今日(日本時間)とそれより後の日は入れない。
 * 公開日ではなく配信日(items.date)で分ける(詳細設計 5.4.2、2026-11-25 オーナー決定)
 */
export function archiveDates(items: readonly Item[], today: string): string[] {
  return broadcastDates(items).filter((date) => date < today)
}

/** 前後を決める一覧。router の ItemFrom はこの型を使う(data から app へ依存しないよう、ここで定める) */
export type NeighborsFrom =
  | { kind: 'genre'; id: string }
  | { kind: 'saved' }
  | { kind: 'archive'; date: string }
  /** さがすの結果から開いたとき。q は検索語(前後を検索結果の並びで決め、戻り先を検索結果にする) */
  | { kind: 'search'; q: string }

/**
 * 前後のネタを返す。詳細の画面の前後移動に使う(仕様 4 章 5)。
 * from がジャンルで記事がそのジャンルなら itemsInGenre の並び、保存で記事が保存の一覧にあれば保存の一覧の並び、
 * バックナンバーで記事がその配信日のものならその日の並び、検索で記事がその検索結果にあれば検索結果の並び。
 * どちらでもなければ同じ放送日の進行表の中で決める。
 * saved は保存の並び(詳細の画面は、開いた時点の控えを渡す)。genres は検索の一致を決めるのに使う(searchItems と同じ)
 */
export function neighbors(
  items: readonly Item[],
  item: Item,
  from?: NeighborsFrom,
  saved: readonly string[] = [],
  genres: readonly Genre[] = [],
): Neighbors {
  let list = itemsOnDate(items, item.date)
  if (from?.kind === 'genre' && item.genre === from.id) {
    list = itemsInGenre(items, from.id)
  } else if (from?.kind === 'saved') {
    const savedList = savedItems(items, saved)
    if (savedList.some((candidate) => candidate.id === item.id)) list = savedList
  } else if (from?.kind === 'archive' && item.date === from.date) {
    // バックナンバーの一覧と同じ並び(その日の sort_order 順)
    list = itemsOnDate(items, from.date)
  } else if (from?.kind === 'search') {
    // さがすの「ニュース」の一覧と同じ並び。記事が結果に無ければ(データが変わったなど)進行表に戻す
    const results = searchItems(items, genres, from.q)
    if (results.some((candidate) => candidate.id === item.id)) list = results
  }
  const index = list.findIndex((candidate) => candidate.id === item.id)
  if (index === -1) return { position: 1, total: 1, prev: null, next: null }
  return {
    position: index + 1,
    total: list.length,
    prev: list[index - 1] ?? null,
    next: list[index + 1] ?? null,
  }
}

export function genreLabelMap(genres: readonly Genre[]): ReadonlyMap<string, string> {
  return new Map(genres.map((genre) => [genre.id, genre.label]))
}

export function genreLabelOf(item: Item, labels: ReadonlyMap<string, string>): string {
  return item.genre === null ? '未分類' : (labels.get(item.genre) ?? item.genre)
}

/** ジャンルの画面用:その genre のネタを新しい順(日付の新しい順、同じ日なら order 順)に並べる */
export function itemsInGenre(items: readonly Item[], genre: string): Item[] {
  return items
    .filter((item) => item.genre === genre)
    .sort((a, b) => b.date.localeCompare(a.date) || a.order - b.order || a.id.localeCompare(b.id))
}

/** 保存の画面用:保存した id の一覧(保存した順)から、新しく保存した順にネタを並べる。見つからない id は除く */
export function savedItems(items: readonly Item[], saved: readonly string[]): Item[] {
  return [...saved]
    .reverse()
    .map((id) => findItem(items, id))
    .filter((item) => item !== null)
}

/** 公式フィードから、指定した種類だけを新しい順(sortAt。公開日不明のものも並べられる)に取り出す */
export function feedOfKinds(feed: readonly FeedEntry[], kinds: readonly FeedKind[]): FeedEntry[] {
  return feed
    .filter((entry) => kinds.includes(entry.kind))
    .sort((a, b) => Date.parse(b.sortAt) - Date.parse(a.sortAt) || a.id.localeCompare(b.id))
}

/** 公式のお知らせ(脆弱性以外)。kind を渡すとその種類だけ */
export function announcements(feed: readonly FeedEntry[], kind: 'all' | FeedKind = 'all'): FeedEntry[] {
  return feedOfKinds(feed, kind === 'all' ? ANNOUNCEMENT_KINDS : [kind])
}

/** 脆弱性(kind が vuln)を新しい順に。severity を渡すとその深刻度だけ */
export function vulnerabilities(feed: readonly FeedEntry[], severity: 'all' | Severity = 'all'): FeedEntry[] {
  const list = feedOfKinds(feed, ['vuln'])
  return severity === 'all' ? list : list.filter((entry) => entry.severity === severity)
}

export interface VulnNeighbors {
  /** 一覧の中での位置(1 から) */
  position: number
  total: number
  prev: FeedEntry | null
  next: FeedEntry | null
}

/**
 * 脆弱性の詳細の前後(詳細設計 5.6.2)。脆弱性の一覧と同じ並び(vulnerabilities() の新しい順)で、
 * 深刻度で絞っていたときはその絞りの中で決める。id がその一覧に無ければ null(前後を出さない)
 */
export function vulnNeighbors(feed: readonly FeedEntry[], id: string, severity: 'all' | Severity = 'all'): VulnNeighbors | null {
  const list = vulnerabilities(feed, severity)
  const index = list.findIndex((entry) => entry.id === id)
  if (index === -1) return null
  return { position: index + 1, total: list.length, prev: list[index - 1] ?? null, next: list[index + 1] ?? null }
}

export function findFeedEntry(feed: readonly FeedEntry[], id: string): FeedEntry | null {
  return feed.find((entry) => entry.id === id) ?? null
}

/** 深刻度ごとの件数(カードの数字) */
export function countBySeverity(vulns: readonly FeedEntry[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, '': 0 }
  for (const entry of vulns) counts[entry.severity] += 1
  return counts
}

/** 脆弱性ウォッチに出す1件:いちばん新しいもの(design_spec 4-1。右の列と中央の帯で同じ1件を出す) */
export function latestVulnerability(feed: readonly FeedEntry[]): FeedEntry | null {
  return vulnerabilities(feed)[0] ?? null
}

/** 脆弱性の取得先のうち、product に取得先の名前が入るもの(netacho-sync の config/feed_sources.json の jvn-new・cisa-kev)。製品は分からない */
const SOURCE_NAME_PRODUCTS: ReadonlySet<string> = new Set(['JVN iPedia', 'KEV'])

/** トップの脆弱性ウォッチの帯に出す製品名。取得先の名前のときは空(詳細設計 5.10.6) */
export function bandProduct(entry: FeedEntry): string {
  return SOURCE_NAME_PRODUCTS.has(entry.product) ? '' : entry.product
}

/** フィードに出てくる製品名(重複なし、名前順) */
export function feedProducts(feed: readonly FeedEntry[]): string[] {
  return [...new Set(feed.map((entry) => entry.product).filter((product) => product !== ''))].sort((a, b) =>
    a.localeCompare(b, 'ja'),
  )
}

/** 検索語の正規化。空白で区切った語をすべて含むものを探す(大文字小文字は区別しない) */
function terms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term !== '')
}

function matches(haystack: readonly string[], query: string): boolean {
  const words = terms(query)
  if (words.length === 0) return false
  const text = haystack.join('\n').toLowerCase()
  return words.every((word) => text.includes(word))
}

/** ネタの検索(見出し・リード・要約・タグ・カテゴリ・出典名・ジャンル名)。新しい順。取り組み(projects)は画面に出さないので探さない(詳細設計 5.7.1) */
export function searchItems(items: readonly Item[], genres: readonly Genre[], query: string): Item[] {
  const labels = genreLabelMap(genres)
  return items
    .filter((item) =>
      matches(
        [
          item.title,
          item.lead,
          item.summary,
          item.sourceTitle,
          item.genre === null ? '' : (labels.get(item.genre) ?? item.genre),
          ...item.tags,
          ...item.categories,
        ],
        query,
      ),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || a.order - b.order || a.id.localeCompare(b.id))
}

/** ジャンルの検索(表示名と id)。渡した一覧の順は保つ */
export function searchGenres(genres: readonly Genre[], query: string): Genre[] {
  return genres.filter((genre) => matches([genre.label, genre.id], query))
}

/** 公式フィードの検索(製品名・ベンダー・見出し・見出しの訳・CVE 番号)。渡した一覧の順は保つ */
export function searchFeed(entries: readonly FeedEntry[], query: string): FeedEntry[] {
  return entries.filter((entry) => matches([entry.product, entry.vendor, entry.title, entry.titleJa ?? '', entry.cve], query))
}


/**
 * 公式フィードの id から、それを解説したニュース(items.related_feed_ids に入っている記事)を引く表(詳細設計 5.12.2)。
 * 1つの id が複数の記事に入っているときは、配信日の新しい記事、同じ日なら番組の順番の早い記事を選ぶ。
 * 読み込み済みのネタの中だけで探す(問い合わせを増やさない)
 */
export function explainerIndex(items: readonly Item[]): Map<string, Item> {
  const index = new Map<string, Item>()
  for (const item of items) {
    for (const feedId of item.relatedFeedIds ?? []) {
      const current = index.get(feedId)
      if (current === undefined || item.date > current.date || (item.date === current.date && item.order < current.order)) {
        index.set(feedId, item)
      }
    }
  }
  return index
}

/**
 * 「新着」か:最初に取った時刻が、前に見た時刻より後なら新着(詳細設計 5.12.3)。
 * 前に見た時刻が無い(初めて)・最初に取った時刻が無い(見本など)・読めない時刻は新着にしない
 */
export function isNewEntry(entry: FeedEntry, seenAt: string | null): boolean {
  if (seenAt === null || entry.firstSeenAt === undefined) return false
  const seen = Date.parse(seenAt)
  const first = Date.parse(entry.firstSeenAt)
  return !Number.isNaN(seen) && !Number.isNaN(first) && first > seen
}

/** 新着の件数 */
export function countNew(entries: readonly FeedEntry[], seenAt: string | null): number {
  return entries.filter((entry) => isNewEntry(entry, seenAt)).length
}

/** タグを比べる形(前後の空白を外し、NFKC と小文字にそろえる) */
function tagKey(tag: string): string {
  return tag.normalize('NFKC').trim().toLowerCase()
}

/** そのタグが付いたニュース(系譜タイムライン、FUT-04)。配信日の古い順、同じ日は id の順 */
export function itemsWithTag(items: readonly Item[], tag: string): Item[] {
  const key = tagKey(tag)
  if (key === '') return []
  return items
    .filter((item) => item.tags.some((other) => tagKey(other) === key))
    .sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date)))
}

/** 配信日の月(YYYY-MM)ごとに分ける。並びは渡した順のまま */
export function groupByMonth(items: readonly Item[]): { month: string; items: Item[] }[] {
  const groups: { month: string; items: Item[] }[] = []
  for (const item of items) {
    const month = item.date.slice(0, 7)
    const last = groups.at(-1)
    if (last?.month === month) last.items.push(item)
    else groups.push({ month, items: [item] })
  }
  return groups
}

/** 日付("YYYY-MM-DD")を n 日ずらす。暦の計算は UTC の正午で行う(端末のタイムゾーンでずれない) */
export function shiftDate(date: string, days: number): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days, 12)).toISOString().slice(0, 10)
}

/** 週刊のまとめの1週(FUT-04、詳細設計 12章):end を含む7日。start は end の6日前 */
export function weekOf(end: string): { start: string; end: string } {
  return { start: shiftDate(end, -6), end }
}

/** 配信日が start〜end(両端を含む)のニュース。配信日の新しい順、同じ日は配信の順 */
export function itemsBetween(items: readonly Item[], start: string, end: string): Item[] {
  return items
    .filter((item) => item.date >= start && item.date <= end)
    .sort((a, b) => (a.date === b.date ? a.order - b.order : b.date.localeCompare(a.date)))
}

/** よく出たタグ(2本以上に付いたもの)。多い順、同じ数は名前の順。表示の形は最初に出た形 */
export function topTags(items: readonly Item[], limit: number): { tag: string; count: number }[] {
  const counts = new Map<string, { tag: string; count: number }>()
  for (const item of items) {
    const seen = new Set<string>()
    for (const tag of item.tags) {
      const key = tagKey(tag)
      if (key === '' || seen.has(key)) continue
      seen.add(key)
      const entry = counts.get(key)
      if (entry === undefined) counts.set(key, { tag: tag.trim(), count: 1 })
      else entry.count += 1
    }
  }
  return [...counts.values()]
    .filter((entry) => entry.count >= 2)
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, limit)
}

/** ジャンルの並び(sortOrder)でニュースを分ける。ジャンルの無い・知らないジャンルのものは最後の「その他」 */
export function groupByGenre(items: readonly Item[], genres: readonly Genre[]): { id: string | null; label: string; items: Item[] }[] {
  const ordered = [...genres].sort((a, b) => a.sortOrder - b.sortOrder)
  const groups = ordered.map((genre) => ({ id: genre.id, label: genre.label, items: items.filter((item) => item.genre === genre.id) }))
  const known = new Set(ordered.map((genre) => genre.id))
  const rest = items.filter((item) => item.genre === null || !known.has(item.genre))
  return [...groups, { id: null, label: 'その他', items: rest }].filter((group) => group.items.length > 0)
}

