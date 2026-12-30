import { afterEach, describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import { createLocalUserStore } from '../data/userStore.ts'
import type { LoadedData } from '../data/source.ts'
import type { FeedEntry, Item } from '../data/types.ts'
import { follow, renderApp, waitForHeading } from '../test/renderApp.tsx'
import { fullSample } from '../test/sampleData.ts'

// 架空のデータ(本物の feed_entries・items ではない)。見本の公式フィードに、説明文・訳・最初に取った時刻を足す

const SEEN_AT = '2026-12-10T00:00:00.000Z'
const AFTER = '2026-12-10T03:00:00.000Z'
const BEFORE = '2026-12-09T03:00:00.000Z'

function withFeed(patch: Record<string, Partial<FeedEntry>>, extraItems: Item[] = []): LoadedData {
  return {
    ...fullSample,
    items: [...fullSample.items, ...extraItems],
    feed: fullSample.feed.map((entry) => (patch[entry.id] === undefined ? entry : { ...entry, ...patch[entry.id] })),
  }
}

function explainer(id: string, relatedFeedIds: string[]): Item {
  const base = fullSample.items[0]
  if (base === undefined) throw new Error('見本が無い')
  return { ...base, id, date: '2026-01-04', order: 1, title: `架空の解説 ${id}`, relatedFeedIds }
}

/** 前に見た時刻を入れた端末から始める(renderApp に置き場を渡すと localStorage を消さない) */
function renderWithSeen(hash: string, data: LoadedData, seen: { feed: string | null; vuln: string | null }) {
  window.localStorage.clear()
  window.localStorage.setItem('nodal-feed-seen', JSON.stringify(seen))
  return renderApp(hash, data, createLocalUserStore(window.localStorage))
}

afterEach(() => {
  window.localStorage.clear()
  window.location.hash = ''
})

describe('脆弱性の詳細の説明(詳細設計 5.12.1)', () => {
  it('TST-FX-02 訳があれば「機械翻訳」の印を付けて訳を出し、原文が 400 字より長ければ一部の訳と添える', async () => {
    const data = withFeed({ 'feed-007': { summary: 'x'.repeat(401), summaryJa: '架空の説明の訳。<script>alert(1)</script>' } })
    renderApp('#/vuln/feed-007', data)
    await waitForHeading('CVE-2026-90001')
    const section = screen.getByRole('region', { name: '説明' })
    expect(within(section).getByText('機械翻訳')).toBeInTheDocument()
    expect(within(section).getByText('架空の説明の訳。<script>alert(1)</script>', { exact: false })).toBeInTheDocument()
    expect(section.querySelector('script')).toBeNull()
    expect(within(section).getByText(/先頭の一部を訳しています/)).toBeInTheDocument()
  })

  it('TST-FX-02 訳が無ければ原文の説明を出し、どちらも無ければ「説明がありません」', async () => {
    const data = withFeed({ 'feed-007': { summary: '架空の説明の原文' } })
    renderApp('#/vuln/feed-007', data)
    await waitForHeading('CVE-2026-90001')
    const section = screen.getByRole('region', { name: '説明' })
    expect(within(section).getByText('架空の説明の原文')).toBeInTheDocument()
    expect(within(section).queryByText('機械翻訳')).not.toBeInTheDocument()
    expect(within(section).queryByText(/先頭の一部/)).not.toBeInTheDocument()

    window.location.hash = '#/vuln/feed-008'
    await waitForHeading('CVE-2026-90002')
    expect(within(screen.getByRole('region', { name: '説明' })).getByText('情報源に説明がありません。')).toBeInTheDocument()
  })
})

describe('翌朝の解説へのリンク(詳細設計 5.12.2)', () => {
  it('TST-FX-03 解説の記事があれば記事の詳細へのリンク、無ければ文だけ', async () => {
    const data = withFeed({}, [explainer('explain-1', ['feed-007', 'feed-011'])])
    renderApp('#/vuln/feed-007', data)
    await waitForHeading('CVE-2026-90001')
    const link = screen.getByRole('link', { name: /ニュースの解説/ })
    expect(link).toHaveAttribute('href', '#/item/explain-1')
    expect(link).toHaveTextContent('架空の解説 explain-1')
    follow(link)
    await waitForHeading('架空の解説 explain-1')

    window.location.hash = '#/vuln/feed-008'
    await waitForHeading('CVE-2026-90002')
    expect(screen.queryByRole('link', { name: /ニュースの解説/ })).not.toBeInTheDocument()
    expect(screen.getByText('解説の記事はまだありません。')).toBeInTheDocument()
  })

  it('TST-FX-03 公式のお知らせの行にも、説明の先頭と解説へのリンクが出る(無い行には出さない)', async () => {
    const data = withFeed({ 'feed-011': { summary: '架空の障害の説明' } }, [explainer('explain-2', ['feed-011'])])
    renderApp('#/feed', data)
    await waitForHeading('公式のお知らせ')
    expect(screen.getByText('架空の障害の説明')).toBeInTheDocument()
    const links = screen.getAllByRole('link', { name: /ニュースの解説/ })
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute('href', '#/item/explain-2')
  })
})

describe('新着の印(詳細設計 5.12.3)', () => {
  it('TST-FX-04 前に見た後に入った脆弱性の件数がトップの帯と左のメニューに出て、一覧の行に印が付き、開いた後は消える', async () => {
    const data = withFeed({ 'feed-007': { firstSeenAt: AFTER }, 'feed-008': { firstSeenAt: BEFORE }, 'feed-011': { firstSeenAt: AFTER } })
    renderWithSeen('#/home', data, { feed: SEEN_AT, vuln: SEEN_AT })
    const band = await screen.findByRole('link', { name: /^脆弱性ウォッチ 新着 1 90日で/ })
    expect(band).toHaveTextContent('新着 1')
    const official = screen.getByRole('navigation', { name: 'OFFICIAL' })
    const side = within(official).getByRole('link', { name: /脆弱性/ })
    expect(within(side).getByText('新着').parentElement).toHaveTextContent(/^新着1$/)

    window.location.hash = '#/vuln'
    await waitForHeading(/脆弱性/)
    const cards = screen.getAllByRole('listitem').filter((li) => li.textContent?.includes('CVE-2026-'))
    const marked = cards.filter((li) => within(li).queryByText('新着') !== null)
    expect(marked).toHaveLength(1)
    expect(marked[0]).toHaveTextContent('CVE-2026-90001')

    window.location.hash = '#/home'
    const after = await screen.findByRole('link', { name: /^脆弱性ウォッチ 90日で/ })
    expect(after).not.toHaveTextContent('新着')
    // お知らせの新着は、脆弱性を開いても消えない(群ごとに持つ)
    expect(screen.getAllByText(/新着/).length).toBeGreaterThan(0)
    const stored = JSON.parse(window.localStorage.getItem('nodal-feed-seen') ?? '{}') as Record<string, string>
    expect(stored.feed).toBe(SEEN_AT)
    expect(Date.parse(stored.vuln ?? '')).toBeGreaterThan(Date.parse(SEEN_AT))
  })

  it('TST-FX-04 初めての端末(前に見た時刻なし)では新着を出さず、今の時刻を入れる', async () => {
    const data = withFeed({ 'feed-007': { firstSeenAt: AFTER } })
    renderWithSeen('#/home', data, { feed: null, vuln: null })
    const band = await screen.findByRole('link', { name: /^脆弱性ウォッチ 90日で/ })
    expect(band).not.toHaveTextContent('新着')
    const stored = JSON.parse(window.localStorage.getItem('nodal-feed-seen') ?? '{}') as Record<string, string | null>
    expect(stored.feed).not.toBeNull()
    expect(stored.vuln).not.toBeNull()
  })
})

describe('悪用中の印(詳細設計 5.12.4)', () => {
  it('TST-FX-06 KEV に載った脆弱性は、CVSS が未評価でも一覧と詳細に「悪用中」が出る(載っていなければ出ない)', async () => {
    const data = withFeed({ 'feed-007': { exploited: true, cvss: null, severity: '' } })
    renderApp('#/vuln', data)
    await waitForHeading('脆弱性')
    const card = screen.getByRole('link', { name: 'CVE-2026-90001' }).closest('li')
    if (card === null) throw new Error('カードが無い')
    expect(within(card).getByText('悪用中')).toBeInTheDocument()
    expect(screen.getAllByText('悪用中')).toHaveLength(1)

    window.location.hash = '#/vuln/feed-007'
    await waitForHeading('CVE-2026-90001')
    expect(screen.getByText('悪用中')).toBeInTheDocument()
  })
})
