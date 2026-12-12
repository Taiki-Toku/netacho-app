// 週刊のまとめ(FUT-04 後半、詳細設計 12章、TST-WK-01〜04)
import { describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import { hrefFor, parseHash } from '../app/router.ts'
import { groupByGenre, itemsBetween, latestDate, shiftDate, topTags, weekOf } from '../data/queries.ts'
import type { Item } from '../data/types.ts'
import { renderApp, waitForHeading } from '../test/renderApp.tsx'
import { fullSample as sample } from '../test/sampleData.ts'

describe('週刊のまとめ', () => {
  it('TST-WK-01 アドレスは #/weekly/<週の最後の日>。日付なし・形の違う日付も読める', () => {
    expect(hrefFor({ name: 'weekly', end: '2026-12-07' })).toBe('#/weekly/2026-12-07')
    expect(parseHash('#/weekly/2026-12-07')).toEqual({ name: 'weekly', end: '2026-12-07' })
    expect(parseHash('#/weekly')).toEqual({ name: 'weekly', end: null })
    expect(parseHash('#/weekly/2026-02-30')).toEqual({ name: 'weekly', end: '' })
    expect(hrefFor({ name: 'weekly', end: null })).toBe('#/weekly')
  })

  it('TST-WK-02 週は最後の日を含む7日。月・年をまたいでもずれない', () => {
    expect(weekOf('2026-12-07')).toEqual({ start: '2026-12-01', end: '2026-12-07' })
    expect(weekOf('2027-01-03')).toEqual({ start: '2026-12-28', end: '2027-01-03' })
    expect(shiftDate('2028-03-01', -1)).toBe('2028-02-29')
  })

  it('TST-WK-03 集計:7日の範囲・よく出たタグ(2本以上、表記ゆれは1つ)・ジャンルごと(知らないものは最後のその他)', () => {
    const base = sample.items[0]!
    const items: Item[] = [
      { ...base, id: 'a', date: '2026-12-07', order: 2, genre: 'g2', tags: ['ｃｌａｕｄｅ', 'MCP'] },
      { ...base, id: 'b', date: '2026-12-07', order: 1, genre: 'g1', tags: ['Claude'] },
      { ...base, id: 'c', date: '2026-12-01', order: 1, genre: 'zz', tags: ['MCP', 'MCP'] },
      { ...base, id: 'd', date: '2026-11-30', order: 1, genre: 'g1', tags: ['Claude'] },
    ]
    const week = itemsBetween(items, '2026-12-01', '2026-12-07')
    expect(week.map((item) => item.id)).toEqual(['b', 'a', 'c'])
    expect(topTags(week, 8)).toEqual([
      { tag: 'Claude', count: 2 },
      { tag: 'MCP', count: 2 },
    ])
    expect(topTags(week, 1)).toHaveLength(1)
    const genres = [
      { ...sample.genres[0]!, id: 'g2', label: '二', sortOrder: 2 },
      { ...sample.genres[0]!, id: 'g1', label: '一', sortOrder: 1 },
    ]
    expect(groupByGenre(week, genres).map((group) => [group.label, group.items.map((item) => item.id)])).toEqual([
      ['一', ['b']],
      ['二', ['a']],
      ['その他', ['c']],
    ])
  })

  it('TST-WK-04 画面:日付なしは最新の配信日の週。期間・本数・ジャンルの一覧、次の週は押せない', async () => {
    renderApp('#/weekly', sample)
    expect(await waitForHeading('週刊のまとめ')).toBeInTheDocument()
    const latest = latestDate(sample.items)!
    const week = weekOf(latest)
    const items = itemsBetween(sample.items, week.start, week.end)
    expect(screen.getByText((text) => text.includes(`ニュース ${String(items.length)}本`))).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: '週を選ぶ' })
    expect(within(nav).queryByRole('link', { name: /^次の週/ })).toBeNull()
    const lists = screen.getAllByRole('list', { name: /のニュース$/ }).filter((list) => list.getAttribute('aria-label') !== 'この週に保存したニュース')
    expect(lists.reduce((sum, list) => sum + within(list).getAllByRole('heading', { level: 3 }).length, 0)).toBe(items.length)
    window.location.hash = ''
  })

  it('TST-WK-04 ニュースの無い週は空の状態、形の違う日付も空の状態', async () => {
    renderApp('#/weekly/2000-01-07', sample)
    expect(await screen.findByText('この週のニュースはありません')).toBeInTheDocument()
    window.location.hash = ''
    renderApp('#/weekly/2026-02-30', sample)
    expect(await screen.findByText('まとめるニュースがありません')).toBeInTheDocument()
    window.location.hash = ''
  })
})
