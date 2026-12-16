// 系譜タイムライン(FUT-04、詳細設計 11章、TST-TL-01〜04)
import { describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import { parseHash, hrefFor } from '../app/router.ts'
import { groupByMonth, itemsWithTag } from '../data/queries.ts'
import type { Item } from '../data/types.ts'
import { renderApp, waitForHeading } from '../test/renderApp.tsx'
import { fullSample as sample } from '../test/sampleData.ts'

const TAG = '業務効率◎'

describe('系譜タイムライン', () => {
  it('TST-TL-01 アドレスは #/timeline?tag=、読み直しても同じ画面', () => {
    const href = hrefFor({ name: 'timeline', tag: TAG })
    expect(href.startsWith('#/timeline?tag=')).toBe(true)
    expect(parseHash(href)).toEqual({ name: 'timeline', tag: TAG })
    expect(parseHash('#/timeline')).toEqual({ name: 'timeline', tag: '' })
  })

  it('TST-TL-02 タグの一致は大文字・小文字・全角半角を区別せず、配信日の古い順。月ごとに分ける', () => {
    const base = sample.items[0]!
    const items: Item[] = [
      { ...base, id: '2026-12-01-01', date: '2026-12-01', tags: ['Claude'] },
      { ...base, id: '2026-11-03-02', date: '2026-11-03', tags: ['ｃｌａｕｄｅ '] },
      { ...base, id: '2026-11-03-01', date: '2026-11-03', tags: ['CLAUDE'] },
      { ...base, id: '2026-11-04-01', date: '2026-11-04', tags: ['OpenAI'] },
    ]
    const found = itemsWithTag(items, 'claude')
    expect(found.map((item) => item.id)).toEqual(['2026-11-03-01', '2026-11-03-02', '2026-12-01-01'])
    expect(groupByMonth(found).map((group) => [group.month, group.items.length])).toEqual([
      ['2026-11', 2],
      ['2026-12', 1],
    ])
    expect(itemsWithTag(items, ' ')).toEqual([])
  })

  it('TST-TL-03 画面:見出し・件数・月の見出しと、さがすへの戻り道', async () => {
    renderApp(hrefFor({ name: 'timeline', tag: TAG }), sample)
    expect(await waitForHeading(`「${TAG}」の年表`)).toBeInTheDocument()
    const expected = itemsWithTag(sample.items, TAG)
    expect(screen.getByText((text) => text.startsWith(`${String(expected.length)}件、古い順`))).toBeInTheDocument()
    const lists = screen.getAllByRole('list', { name: /月のニュース$/ })
    expect(lists.reduce((sum, list) => sum + within(list).getAllByRole('heading', { level: 3 }).length, 0)).toBe(expected.length)
    expect(screen.getByRole('link', { name: `「${TAG}」をさがすで見る` })).toBeInTheDocument()
    window.location.hash = ''
  })

  it('TST-TL-03 無いタグは空の状態。タグの文字は要素にならない', async () => {
    const tag = '<b>x</b>'
    renderApp(hrefFor({ name: 'timeline', tag }), sample)
    expect(await waitForHeading(`「${tag}」の年表`)).toBeInTheDocument()
    expect(screen.getByText('このタグのニュースはありません')).toBeInTheDocument()
    expect(document.querySelector('main b')).toBeNull()
    window.location.hash = ''
  })

  it('タグ無しの #/timeline は、空のかっこを見出しにせず、さがすへの入口を出す', async () => {
    renderApp('#/timeline', sample)
    expect(await waitForHeading('年表')).toBeInTheDocument()
    expect(screen.getByText('タグが選ばれていません')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'さがすを開く' })).toHaveAttribute('href', '#/search')
    window.location.hash = ''
  })

  it('TST-TL-04 さがすで検索語がタグと一致したときだけ、年表への入口を出す', async () => {
    renderApp(hrefFor({ name: 'search', q: TAG }), sample)
    await waitForHeading(`「${TAG}」の結果`)
    const link = screen.getByRole('link', { name: new RegExp(`「${TAG}」の年表を見る`) })
    expect(link).toHaveAttribute('href', hrefFor({ name: 'timeline', tag: TAG }))
    window.location.hash = ''
    renderApp(hrefFor({ name: 'search', q: 'サンプルOS' }), sample)
    await waitForHeading('「サンプルOS」の結果')
    expect(screen.queryByRole('link', { name: /の年表を見る/ })).not.toBeInTheDocument()
    window.location.hash = ''
  })
})
