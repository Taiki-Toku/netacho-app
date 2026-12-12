import { describe, expect, it } from 'vitest'
import { createLocalFeedSeenStore, formatNewCount, seenGroupOf } from './feedSeen.ts'
import { parseFeedEntry, parseItem } from './parse.ts'
import { countNew, explainerIndex, isNewEntry } from './queries.ts'
import type { FeedEntry, Item } from './types.ts'

// 架空のデータ(本物の feed_entries・items ではない)
function entry(id: string, firstSeenAt?: string): FeedEntry {
  const parsed = parseFeedEntry({ id, kind: 'vuln', title: '架空', publishedAt: '2026-12-01T00:00:00Z', firstSeenAt })
  if (parsed === null) throw new Error('見本の形が違う')
  return parsed
}

function item(id: string, date: string, order: number, relatedFeedIds: string[]): Item {
  const parsed = parseItem({ id, date, order, title: `架空の記事 ${id}`, relatedFeedIds })
  if (parsed === null) throw new Error('見本の形が違う')
  return parsed
}

const FEED_A = 'a'.repeat(32)
const FEED_B = 'b'.repeat(32)

describe('新着の判定(詳細設計 5.12.3)', () => {
  it('TST-FX-04 前に見た時刻より後に入った行だけが新着。時刻が無い・読めないときは新着にしない', () => {
    const seen = '2026-12-10T00:00:00.000Z'
    expect(isNewEntry(entry('x', '2026-12-10T00:00:01Z'), seen)).toBe(true)
    expect(isNewEntry(entry('x', '2026-12-10T00:00:00Z'), seen)).toBe(false)
    expect(isNewEntry(entry('x', '2026-12-09T23:59:59Z'), seen)).toBe(false)
    expect(isNewEntry(entry('x'), seen)).toBe(false)
    expect(isNewEntry(entry('x', '2026-12-10T00:00:01Z'), null)).toBe(false)
    expect(isNewEntry(entry('x', '2026-12-10T00:00:01Z'), 'not-a-date')).toBe(false)
    expect(countNew([entry('a', '2026-12-10T01:00:00Z'), entry('b', '2026-12-09T01:00:00Z'), entry('c', '2026-12-10T02:00:00Z')], seen)).toBe(2)
  })

  it('TST-FX-04 件数は 99 まではそのまま、100 以上は 99+', () => {
    expect(formatNewCount(1)).toBe('1')
    expect(formatNewCount(99)).toBe('99')
    expect(formatNewCount(100)).toBe('99+')
  })

  it('TST-FX-04 群は、お知らせの一覧が feed、脆弱性の一覧と詳細が vuln、ほかは null', () => {
    expect(seenGroupOf({ name: 'feed', kind: 'all' })).toBe('feed')
    expect(seenGroupOf({ name: 'vuln', severity: 'all' })).toBe('vuln')
    expect(seenGroupOf({ name: 'vuln-detail', id: 'x', severity: 'all' })).toBe('vuln')
    expect(seenGroupOf({ name: 'home' })).toBeNull()
  })
})

describe('前に見た時刻の置き場(詳細設計 5.12.3)', () => {
  it('TST-FX-04 書いた時刻を群ごとに持ち、localStorage から読み直せる。壊れた値は空から始める', () => {
    window.localStorage.clear()
    const store = createLocalFeedSeenStore(window.localStorage)
    expect(store.getState()).toEqual({ feed: null, vuln: null })
    let calls = 0
    store.subscribe(() => {
      calls += 1
    })
    store.markSeen('vuln', '2026-12-10T00:00:00.000Z')
    store.markSeen('vuln', '2026-12-10T00:00:00.000Z')
    store.markSeen('feed', 'not-a-date')
    expect(calls).toBe(1)
    expect(createLocalFeedSeenStore(window.localStorage).getState()).toEqual({ feed: null, vuln: '2026-12-10T00:00:00.000Z' })
    window.localStorage.setItem('nodal-feed-seen', '{壊れた')
    expect(createLocalFeedSeenStore(window.localStorage).getState()).toEqual({ feed: null, vuln: null })
    window.localStorage.setItem('nodal-feed-seen', JSON.stringify({ feed: 42, vuln: 'x' }))
    expect(createLocalFeedSeenStore(window.localStorage).getState()).toEqual({ feed: null, vuln: null })
    window.localStorage.clear()
  })

  it('TST-FX-04 localStorage が使えなくても落ちず、画面の中では反映する', () => {
    const broken = {
      getItem: () => {
        throw new Error('使えない')
      },
      setItem: () => {
        throw new Error('使えない')
      },
    } as unknown as Storage
    const store = createLocalFeedSeenStore(broken)
    expect(store.getState()).toEqual({ feed: null, vuln: null })
    store.markSeen('feed', '2026-12-10T00:00:00.000Z')
    expect(store.getState().feed).toBe('2026-12-10T00:00:00.000Z')
    expect(createLocalFeedSeenStore(null).getState()).toEqual({ feed: null, vuln: null })
  })
})

describe('解説の記事の表(詳細設計 5.12.2)', () => {
  it('TST-FX-03 related_feed_ids から記事を引く。重なったら配信日の新しい記事、同じ日なら順番の早い記事', () => {
    const index = explainerIndex([
      item('old', '2026-12-08', 1, [FEED_A]),
      item('new-2', '2026-12-09', 2, [FEED_A, FEED_B]),
      item('new-1', '2026-12-09', 1, [FEED_B]),
    ])
    expect(index.get(FEED_A)?.id).toBe('new-2')
    expect(index.get(FEED_B)?.id).toBe('new-1')
    expect(index.get('c'.repeat(32))).toBeUndefined()
  })
})
