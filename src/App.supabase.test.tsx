// Supabase モード(Backend を渡したとき)の画面の試験。Backend はモックで、通信はしない
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { App } from './App.tsx'
import { FeedLoadError } from './data/backend.ts'
import { rowsToFeed } from './data/feedRow.ts'
import type { FeedEntry } from './data/types.ts'
import genresJson from '../fixtures/genres.json'
import { MOCK_TOTP, mockBackend } from './test/mockBackend.ts'
import { follow, freshUserStore, waitForHeading } from './test/renderApp.tsx'
import { fullSample } from './test/sampleData.ts'

function renderSupabase(backend: ReturnType<typeof mockBackend>, hash = '') {
  window.location.hash = hash
  render(<App backend={backend} userStore={freshUserStore()} />)
}

afterEach(() => {
  vi.useRealTimers()
  window.location.hash = ''
})

describe('Supabase モード:ログイン', () => {
  it('セッションが無いときはログインだけを出す(ほかの画面・メニューは出さない)', async () => {
    const backend = mockBackend()
    renderSupabase(backend)
    expect(await waitForHeading('ログイン')).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    // ふだんはパスワード(パスワードマネージャーが埋められる autocomplete)。メールのコードは予備
    // 招待で入った人はアカウント名で入るので、欄は text(キーボードはメールの形)
    expect(screen.getByLabelText('メールアドレスまたはアカウント名')).toHaveAttribute('type', 'text')
    expect(screen.getByLabelText('メールアドレスまたはアカウント名')).toHaveAttribute('autocomplete', 'username')
    expect(screen.getByLabelText('パスワード')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('パスワード')).toHaveAttribute('autocomplete', 'current-password')
    expect(screen.getByRole('button', { name: 'メールで確認コードを受け取る' })).toBeInTheDocument()
    expect(backend.loadItems).not.toHaveBeenCalled()
  })

  it('コードを送る → 6桁を入れる → ホームが出る', async () => {
    const backend = mockBackend({ loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend, '#/saved')
    await waitForHeading('ログイン')
    fireEvent.click(screen.getByRole('button', { name: 'メールで確認コードを受け取る' }))
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: ' owner@example.com ' } })
    fireEvent.click(screen.getByRole('button', { name: '確認コードを送信' }))

    const codeInput = await screen.findByLabelText('確認コード')
    expect(backend.auth.sendCode).toHaveBeenCalledWith('owner@example.com')
    expect(screen.getByText(/^登録済みのメールアドレスなら、確認コードを送信しました/)).toHaveAttribute('aria-live', 'polite')
    expect(codeInput).toHaveAttribute('inputmode', 'numeric')
    expect(codeInput).toHaveAttribute('autocomplete', 'one-time-code')
    await waitFor(() => {
      expect(codeInput).toHaveFocus()
    })

    // 数字以外は入らず、6桁まで
    fireEvent.change(codeInput, { target: { value: '12a3-4５67' } })
    expect(codeInput).toHaveValue('123456')
    fireEvent.click(screen.getByRole('button', { name: 'ログイン' }))

    // 前の画面(#/saved)ではなく、ホームから始まる
    expect(await waitForHeading('今日のニュース')).toBeInTheDocument()
    expect(backend.auth.verifyCode).toHaveBeenCalledWith('owner@example.com', '123456')
    expect(window.location.hash).toBe('#/home')
    // Supabase のネタには「見本の架空データ」の添え書きを出さない
    expect(screen.queryByText('表示しているのは、すべて見本用の架空データです。')).not.toBeInTheDocument()
  })

  it('コードが違うときは、その旨を aria-live の欄に出す', async () => {
    const backend = mockBackend({ verifyResult: { ok: false, reason: 'invalid-code', code: 'otp_expired' } })
    renderSupabase(backend)
    await waitForHeading('ログイン')
    fireEvent.click(screen.getByRole('button', { name: 'メールで確認コードを受け取る' }))
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'owner@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: '確認コードを送信' }))
    fireEvent.change(await screen.findByLabelText('確認コード'), { target: { value: '000000' } })
    fireEvent.click(screen.getByRole('button', { name: 'ログイン' }))
    expect(await screen.findByText('コードが違うか、期限が切れています。')).toHaveAttribute('aria-live', 'polite')
    expect(screen.getByRole('heading', { level: 1, name: 'ログイン' })).toBeInTheDocument()
  })

  it('送れなかった理由ごとの文言。分からない失敗は code だけを添える', async () => {
    const backend = mockBackend()
    backend.auth.sendCode
      .mockResolvedValueOnce({ ok: false, reason: 'rate-limit' })
      .mockResolvedValueOnce({ ok: false, reason: 'network' })
      .mockResolvedValueOnce({ ok: false, reason: 'unknown', code: 'unexpected_failure' })
    renderSupabase(backend)
    await waitForHeading('ログイン')
    fireEvent.click(screen.getByRole('button', { name: 'メールで確認コードを受け取る' }))
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'someone@example.com' } })
    const send = screen.getByRole('button', { name: '確認コードを送信' })
    for (const text of [
      'コードを送る回数の上限に達しました。しばらく待ってから、もう一度試してください。',
      '通信に失敗しました。電波の状態を確かめて、もう一度試してください。',
      'ログインできませんでした(unexpected_failure)。',
    ]) {
      fireEvent.click(send)
      expect(await screen.findByText(text)).toHaveAttribute('aria-live', 'polite')
    }
  })

  it('登録されていないアドレスでも、送れたときと同じ表示で6桁の欄に進む(利用者の列挙を防ぐ)', async () => {
    const backend = mockBackend()
    backend.auth.sendCode.mockResolvedValueOnce({ ok: false, reason: 'not-allowed', code: 'otp_disabled' })
    renderSupabase(backend)
    await waitForHeading('ログイン')
    fireEvent.click(screen.getByRole('button', { name: 'メールで確認コードを受け取る' }))
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'someone@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: '確認コードを送信' }))
    expect(await screen.findByLabelText('確認コード')).toBeInTheDocument()
    expect(screen.getByText(/^登録済みのメールアドレスなら、確認コードを送信しました/)).toHaveAttribute('aria-live', 'polite')
    expect(screen.queryByText('このメールアドレスでは使えません。')).not.toBeInTheDocument()

    // アドレスを変えても、60 秒の待ちは消えない(上限の表示の有無で登録済みかを見分けられないように)
    fireEvent.click(screen.getByRole('button', { name: 'メールアドレスを変更' }))
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'other@example.com' } })
    expect(screen.getByRole('button', { name: '確認コードを送信' })).toBeDisabled()
    fireEvent.submit(screen.getByLabelText('メールアドレス'))
    expect(backend.auth.sendCode).toHaveBeenCalledTimes(1)
  })

  it('送ってから 60 秒は送り直せず、残りの秒数を出す', async () => {
    vi.useFakeTimers()
    const backend = mockBackend()
    renderSupabase(backend)
    await act(async () => {
      await vi.runOnlyPendingTimersAsync()
    })
    fireEvent.click(screen.getByRole('button', { name: 'メールで確認コードを受け取る' }))
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'owner@example.com' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '確認コードを送信' }))
      await Promise.resolve()
    })
    const resend = screen.getByRole('button', { name: '確認コードを再送信' })
    expect(resend).toBeDisabled()
    expect(screen.getByText('あと60秒')).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(59_000)
    })
    expect(resend).toBeDisabled()
    expect(screen.getByText('あと1秒')).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000)
    })
    expect(resend).toBeEnabled()
    expect(screen.queryByText(/^あと\d+秒$/)).not.toBeInTheDocument()
    await act(async () => {
      fireEvent.click(resend)
      await Promise.resolve()
    })
    expect(backend.auth.sendCode).toHaveBeenCalledTimes(2)
    expect(resend).toBeDisabled()
  })

  it('「メールアドレスを変更」で最初の欄に戻る', async () => {
    renderSupabase(mockBackend())
    await waitForHeading('ログイン')
    fireEvent.click(screen.getByRole('button', { name: 'メールで確認コードを受け取る' }))
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'owner@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: '確認コードを送信' }))
    fireEvent.click(await screen.findByRole('button', { name: 'メールアドレスを変更' }))
    expect(screen.getByLabelText('メールアドレス')).toHaveValue('owner@example.com')
    expect(screen.queryByLabelText('確認コード')).not.toBeInTheDocument()
  })
})

describe('Supabase モード:ネタの読み込み', () => {
  it('TST-FEEDUI-04 読み込みに失敗したら、見本のネタを出さずに失敗の文言と再読み込みのボタンを出す', async () => {
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.reject(new Error('ニュースを読み込めませんでした(PGRST301)')) })
    renderSupabase(backend)
    expect(await screen.findByText('データを読み込めませんでした')).toBeInTheDocument()
    expect(screen.getByText('ニュースを読み込めませんでした(PGRST301)')).toBeInTheDocument()
    expect(screen.queryByText(fullSample.items[0]!.title)).not.toBeInTheDocument()

    backend.loadItems.mockResolvedValueOnce(fullSample.items)
    fireEvent.click(screen.getByRole('button', { name: 'もう一度読み込む' }))
    expect(await waitForHeading('今日のニュース')).toBeInTheDocument()
    expect(backend.loadItems).toHaveBeenCalledTimes(2)
  })

  it('ニュースを読めないときもメニューから設定・使い方・アカウントを開けて、プロフィールからログアウトできる', async () => {
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.reject(new Error('通信に失敗しました')) })
    renderSupabase(backend)
    expect(await screen.findByRole('alert')).toHaveTextContent('データを読み込めませんでした')
    const main = within(screen.getByRole('main'))

    function openAccountMenuLink(name: string) {
      fireEvent.click(screen.getByRole('button', { name: 'アカウント' }))
      follow(screen.getByRole('link', { name }))
    }

    openAccountMenuLink('About')
    expect(await waitForHeading('このアプリについて')).toHaveFocus()
    expect(main.getByText('最後に読み込んだ時刻')).toBeInTheDocument()
    expect(main.getByText('読み込めませんでした', { selector: 'dd' })).toBeInTheDocument()
    expect(main.queryByRole('alert')).not.toBeInTheDocument()

    openAccountMenuLink('Help')
    expect(await waitForHeading('使い方')).toHaveFocus()
    expect(main.getByRole('heading', { name: '画面の見方' })).toBeInTheDocument()

    const official = within(screen.getByRole('navigation', { name: 'OFFICIAL' }))
    const vulnerabilityLink = official.getByRole('link', { name: /^脆弱性/ })
    expect(vulnerabilityLink).toHaveAccessibleName('脆弱性')
    follow(vulnerabilityLink)
    expect(await main.findByRole('alert')).toHaveTextContent('データを読み込めませんでした')
    expect(main.getByRole('button', { name: 'もう一度読み込む' })).toBeInTheDocument()
    expect(main.queryByText('表示できるニュースがありません')).not.toBeInTheDocument()

    openAccountMenuLink('Account')
    expect(await waitForHeading('プロフィール')).toHaveFocus()
    const accountNav = within(screen.getByRole('navigation', { name: 'アカウントの区分' }))
    follow(accountNav.getByRole('link', { name: 'Security' }))
    expect(await waitForHeading('ログインとセキュリティ')).toHaveFocus()
    expect(document.title).toBe('ログインとセキュリティ - NODAL')
    follow(accountNav.getByRole('link', { name: 'Profile' }))
    expect(await waitForHeading('プロフィール')).toHaveFocus()
    expect(backend.loadItems).toHaveBeenCalledTimes(1)
    expect(document.title).toBe('プロフィール - NODAL')
    fireEvent.click(main.getByRole('button', { name: 'ログアウト' }))
    expect(await waitForHeading('ログイン')).toBeInTheDocument()
    expect(document.title).toBe('NODAL')
    expect(backend.auth.signOut).toHaveBeenCalledOnce()
    expect(screen.queryByRole('heading', { name: 'プロフィール' })).not.toBeInTheDocument()
  })

  it('0件のときは、許可ユーザーでない可能性を出す。設定の画面は出る(ログアウトできる)', async () => {
    renderSupabase(mockBackend({ signedIn: true }))
    expect(await screen.findByText('表示できるニュースがありません')).toBeInTheDocument()
    expect(screen.getByText('このアカウントには閲覧の許可がない可能性があります。')).toBeInTheDocument()
    window.location.hash = '#/account'
    expect(await waitForHeading('プロフィール')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ログアウト' })).toBeInTheDocument()
  })

  it('ジャンルは genres.json のまま、公式フィードは空', async () => {
    renderSupabase(mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) }))
    await waitForHeading('今日のニュース')
    expect(screen.getByText('公式情報はまだありません')).toBeInTheDocument()
    expect(genresJson.map((genre) => genre.id)).not.toContain('vuln')
  })
})

describe('Supabase モード:公式フィードの読み込み', () => {
  // 架空の脆弱性(本物の feed_entries のデータではない)
  const vulnWithoutSeverity: FeedEntry = {
    id: 'vuln-no-severity',
    kind: 'vuln',
    product: '架空製品',
    vendor: '架空ベンダー',
    title: '深刻度の無い架空の脆弱性',
    publishedAt: '2026-11-19T00:00:00+00:00',
    sortAt: '2026-11-19T00:00:00+00:00',
    url: '',
    severity: '',
    status: '',
    cve: 'CVE-2099-0001',
    cvss: null,
  }

  it('ネタと公式フィードを両方読み、失敗の1行は出さない', async () => {
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items), loadFeed: () => Promise.resolve([vulnWithoutSeverity]) })
    renderSupabase(backend, '#/vuln')
    await waitForHeading('脆弱性')
    expect(screen.getByRole('heading', { name: 'CVE-2099-0001' })).toBeInTheDocument()
    expect(screen.queryByText(/^公式フィードを読み込めませんでした/)).not.toBeInTheDocument()
    expect(backend.loadItems).toHaveBeenCalledTimes(1)
    expect(backend.loadFeed).toHaveBeenCalledTimes(1)
  })

  it('TST-FEEDUI-03 公式フィードだけ失敗:ネタは出て、公式のお知らせ・脆弱性の画面に失敗の1行が出る。見本のフィードは出ない', async () => {
    const backend = mockBackend({
      signedIn: true,
      loadItems: () => Promise.resolve(fullSample.items),
      loadFeed: () => Promise.reject(new FeedLoadError('PGRST301')),
    })
    renderSupabase(backend)
    expect(await waitForHeading('今日のニュース')).toBeInTheDocument()
    expect(screen.queryByText('データを読み込めませんでした')).not.toBeInTheDocument()
    // ネタが実際に出ている(最新日の1本の見出し)
    const latest = fullSample.items.find((item) => item.date === '2026-01-03')
    if (latest === undefined) throw new Error('見本に最新日のネタがありません')
    expect(screen.getAllByText(latest.title).length).toBeGreaterThan(0)

    for (const [hash, heading] of [
      ['#/feed', '公式のお知らせ'],
      ['#/vuln', '脆弱性'],
    ] as const) {
      window.location.hash = hash
      await waitForHeading(heading)
      const line = screen.getByText('公式フィードを読み込めませんでした(PGRST301)')
      expect(line).toHaveAttribute('role', 'status')
      for (const entry of fullSample.feed) {
        expect(screen.queryByText(entry.title)).not.toBeInTheDocument()
      }
    }
  })

  it('TST-FEEDUI-03 FeedLoadError でない失敗(通信の例外など)は、中身を出さずに決まった文だけ', async () => {
    const backend = mockBackend({
      signedIn: true,
      loadItems: () => Promise.resolve(fullSample.items),
      loadFeed: () => Promise.reject(new TypeError('サーバーや通信の詳しい文言')),
    })
    renderSupabase(backend, '#/feed')
    await waitForHeading('公式のお知らせ')
    expect(screen.getByText('公式フィードを読み込めませんでした')).toHaveAttribute('role', 'status')
    expect(screen.queryByText(/詳しい文言/)).not.toBeInTheDocument()
  })

  it('TST-FEEDUI-05 severity が空の脆弱性は「未評価」', async () => {
    renderSupabase(
      mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items), loadFeed: () => Promise.resolve([vulnWithoutSeverity]) }),
      '#/vuln',
    )
    await waitForHeading('脆弱性')
    const card = screen.getByText('深刻度の無い架空の脆弱性').closest('li')
    if (card === null) throw new Error('脆弱性のカードがありません')
    expect(within(card).getByText('未評価')).toBeInTheDocument()
    expect(screen.queryByText('不明')).not.toBeInTheDocument()
  })
})

describe('Supabase モード:公開日不明', () => {
  // 架空の行(本物の feed_entries のデータではない)。行の変換(feedRow)を通して渡す
  const row = { vendor: '架空ベンダー', product: '架空製品', url: null, severity: null, cvss: null, cve_ids: null, status: null }
  const feed = rowsToFeed([
    { ...row, id: 'old-known', kind: 'release', title: '公開日のある古いお知らせ', published_at: '2026-11-10T00:00:00+00:00', sort_at: '2026-11-10T00:00:00+00:00' },
    { ...row, id: 'new-unknown', kind: 'release', title: '公開日の無い新しいお知らせ', published_at: null, sort_at: '2026-11-20T00:00:00+00:00' },
    { ...row, id: 'vuln-unknown', kind: 'vuln', title: '公開日の無い架空の脆弱性', cve_ids: ['CVE-2099-0002'], published_at: null, sort_at: '2026-11-20T00:00:00+00:00' },
  ])

  function renderWithFeed(hash: string) {
    renderSupabase(mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items), loadFeed: () => Promise.resolve(feed) }), hash)
  }

  it('TST-FEEDUI-08 published_at が null の行は「公開日不明」と出し、並びは sort_at の新しい順のまま', async () => {
    renderWithFeed('#/feed')
    await waitForHeading('公式のお知らせ')
    const rows = within(screen.getByRole('list', { name: '公式のお知らせ' })).getAllByRole('listitem')
    expect(rows.map((li) => li.textContent)).toEqual([expect.stringContaining('公開日の無い新しいお知らせ'), expect.stringContaining('公開日のある古いお知らせ')])
    const [first, second] = rows
    if (first === undefined || second === undefined) throw new Error('お知らせが2行ありません')
    expect(within(first).getByText('公開日不明')).toBeInTheDocument()
    // 公開日のある行は今までどおり日時(取った時刻を公開日として出さない)
    expect(within(second).queryByText('公開日不明')).not.toBeInTheDocument()
    expect(within(second).getByText('11/10 09:00')).toBeInTheDocument()
    // 右の欄も同じ
    const rail = screen.getByRole('heading', { level: 2, name: '公式のお知らせ' }).closest('section')
    if (rail === null) throw new Error('右の欄がありません')
    expect(within(rail).getByText('公開日不明')).toBeInTheDocument()
  })

  it('TST-FEEDUI-08 脆弱性のカードは「公開 」を付けずに「公開日不明」だけ。詳細の公開日も「公開日不明」', async () => {
    renderWithFeed('#/vuln')
    await waitForHeading('脆弱性')
    const card = screen.getByText('公開日の無い架空の脆弱性').closest('li')
    if (card === null) throw new Error('脆弱性のカードがありません')
    expect(within(card).getByText('公開日不明')).toBeInTheDocument()
    expect(within(card).queryByText(/公開 /)).not.toBeInTheDocument()

    window.location.hash = '#/vuln/vuln-unknown'
    await waitForHeading('CVE-2099-0002')
    expect(screen.getByText('公開日不明')).toBeInTheDocument()
  })

  it('TST-FEEDUI-08 見本(fixtures)のフィードは今までどおり日時を出し、「公開日不明」は出ない', async () => {
    expect(fullSample.feed.every((entry) => entry.sortAt === entry.publishedAt && entry.publishedAt !== '')).toBe(true)
    window.location.hash = '#/feed'
    render(<App load={() => Promise.resolve(fullSample)} userStore={freshUserStore()} />)
    await waitForHeading('公式のお知らせ')
    expect(screen.queryByText('公開日不明')).not.toBeInTheDocument()
    window.location.hash = '#/vuln'
    await waitForHeading('脆弱性')
    expect(screen.queryByText('公開日不明')).not.toBeInTheDocument()
    expect(screen.getAllByText(/^公開 \d+月\d+日$/).length).toBeGreaterThan(0)
  })
})

describe('Supabase モード:ログアウト', () => {
  it('「保存」の画面にはログアウトが無い', async () => {
    renderSupabase(mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) }), '#/saved')
    await waitForHeading('保存したニュース')
    expect(screen.queryByRole('button', { name: 'ログアウト' })).not.toBeInTheDocument()
  })

  it('設定の画面にメールアドレスを出し(基盤の名前は出さない)、ログアウトで、ネタを手放してログイン画面に戻る', async () => {
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend, '#/account')
    await waitForHeading('プロフィール')
    expect(screen.getByText('owner@example.com')).toBeInTheDocument()
    expect(screen.queryByText(/Supabase/)).not.toBeInTheDocument()
    expect(screen.queryByText('ログインしていません。見本のデータを表示しています。')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'ログアウト' }))
    expect(await waitForHeading('ログイン')).toBeInTheDocument()
    expect(backend.auth.signOut).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()

    // 同じ人がもう一度ログインすると、ネタは読み直す(前に読んだものを持ち越さない)
    fireEvent.click(screen.getByRole('button', { name: 'メールで確認コードを受け取る' }))
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'owner@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: '確認コードを送信' }))
    fireEvent.change(await screen.findByLabelText('確認コード'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'ログイン' }))
    await waitForHeading('今日のニュース')
    expect(backend.loadItems).toHaveBeenCalledTimes(2)
  })

  it('ログイン中の設定(About)は「このアプリについて」だけ。Account の Profile と Security を行き来でき、移るたびに見出しへフォーカスが移る', async () => {
    renderSupabase(mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) }), '')
    await waitForHeading('今日のニュース')
    // メニューの About から移ったときと同じく、アプリの中で画面が変わったら見出しへフォーカスを移す
    window.location.hash = '#/settings'
    expect(await waitForHeading('このアプリについて')).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'ログアウト' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '保存と記録をすべて削除' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'アカウント' })).not.toBeInTheDocument()
    // 設定・アカウントではジャンルの帯を出さない
    expect(screen.queryByRole('navigation', { name: 'ジャンルのタブ' })).not.toBeInTheDocument()
    window.location.hash = '#/account'
    expect(await waitForHeading('プロフィール')).toHaveFocus()
    expect(screen.getByText('保存と開いた記事の記録を削除します。アカウントは削除しません。')).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'アカウントの区分' })
    expect(within(nav).getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Security' })).toHaveAttribute('href', '#/account/security')
    window.location.hash = '#/account/security'
    expect(await waitForHeading('ログインとセキュリティ')).toHaveFocus()
    expect(within(screen.getByRole('navigation', { name: 'アカウントの区分' })).getByRole('link', { name: 'Security' })).toHaveAttribute('aria-current', 'page')
    window.location.hash = ''
  })

  it('Profile の表示名:未設定から保存すると、Profile とメニューに名前とメールの2行で出る。空で保存すると未設定に戻る', async () => {
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend, '#/account')
    await waitForHeading('プロフィール')
    expect(screen.getByText('未設定')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '表示名を変更' }))
    const input = screen.getByLabelText('表示名')
    // 41 文字は保存しない(送らずに、欄の下に理由を出す)
    fireEvent.change(input, { target: { value: 'あ'.repeat(41) } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('40文字以内')
    expect(backend.auth.setDisplayName).not.toHaveBeenCalled()
    // 前後の空白は除いて保存する。HTML は文字のまま出す
    fireEvent.change(screen.getByLabelText('表示名'), { target: { value: '  <b>Ast</b>  ' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByText('表示名を保存しました')).toBeInTheDocument()
    expect(backend.auth.setDisplayName).toHaveBeenCalledWith('<b>Ast</b>')
    expect(screen.getByText('<b>Ast</b>')).toBeInTheDocument()
    expect(document.querySelector('main b')).toBeNull()

    const button = screen.getByRole('button', { name: 'アカウント' })
    fireEvent.click(button)
    const panel = document.getElementById(button.getAttribute('aria-controls') ?? '')!
    expect(within(panel).getByText('<b>Ast</b>')).toBeInTheDocument()
    expect(within(panel).getByText('owner@example.com')).toBeInTheDocument()
    expect(within(panel).queryByText('Signed in as')).not.toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })

    // 空で保存すると未設定に戻る(メニューは「Signed in as」とメールの形に戻る)
    fireEvent.click(screen.getByRole('button', { name: '表示名を変更' }))
    fireEvent.change(screen.getByLabelText('表示名'), { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByText('表示名を削除しました')).toBeInTheDocument()
    expect(backend.auth.setDisplayName).toHaveBeenLastCalledWith(null)
    expect(screen.getByText('未設定')).toBeInTheDocument()
  })

  it('Profile の表示名:保存に失敗したら、欄を開いたまま理由を出す。キャンセルで閉じる', async () => {
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) })
    backend.auth.setDisplayName.mockResolvedValueOnce({ ok: false, reason: 'network' })
    renderSupabase(backend, '#/account')
    await waitForHeading('プロフィール')
    fireEvent.click(screen.getByRole('button', { name: '表示名を変更' }))
    fireEvent.change(screen.getByLabelText('表示名'), { target: { value: 'Ast' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('保存できませんでした')
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(screen.queryByLabelText('表示名')).not.toBeInTheDocument()
    expect(screen.getByText('未設定')).toBeInTheDocument()
  })

  it('右上のアカウントのメニュー:メールアドレスと Account・About・Help・Weekly digest・Sign out(Saved は下のナビと左の列にある)。Esc で閉じる', async () => {
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend, '')
    await waitForHeading('今日のニュース')
    expect(screen.queryByRole('link', { name: '設定' })).not.toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'アカウント' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const panel = () => document.getElementById(button.getAttribute('aria-controls') ?? '')!
    expect(within(panel()).getByText('owner@example.com')).toBeInTheDocument()
    expect(within(panel()).getByRole('link', { name: 'Account' })).toHaveAttribute('href', '#/account')
    expect(within(panel()).getByRole('link', { name: 'About' })).toHaveAttribute('href', '#/settings')
    expect(within(panel()).getByRole('link', { name: 'Help' })).toHaveAttribute('href', '#/help')
    expect(within(panel()).queryByRole('link', { name: 'Saved' })).not.toBeInTheDocument()
    expect(within(panel()).getByRole('link', { name: 'Weekly digest' })).toHaveAttribute('href', '#/weekly')
    within(panel()).getByRole('link', { name: 'Account' }).focus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).toHaveFocus()

    // 項目を選んで画面が変わると閉じる
    fireEvent.click(button)
    window.location.hash = '#/settings/security'
    expect(await waitForHeading('ログインとセキュリティ')).toBeInTheDocument()
    expect(button).toHaveAttribute('aria-expanded', 'false')

    // Tab でメニューの外へ出ると閉じる
    fireEvent.click(button)
    fireEvent.focusOut(within(panel()).getByRole('link', { name: 'About' }), { relatedTarget: document.body })
    expect(button).toHaveAttribute('aria-expanded', 'false')

    // 外を押すと閉じる。ログアウトはログイン画面へ
    fireEvent.click(button)
    fireEvent.pointerDown(document.body)
    expect(button).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button)
    fireEvent.click(within(panel()).getByRole('button', { name: 'Sign out' }))
    expect(await waitForHeading('ログイン')).toBeInTheDocument()
    expect(backend.auth.signOut).toHaveBeenCalledTimes(1)
    window.location.hash = ''
  })

  it('TST-PREF-08 ログアウトで端末の nodal-user と nodal-feed-seen を消す', async () => {
    const firstId = fullSample.items[0]?.id ?? ''
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items), accountSaved: [firstId] })
    window.location.hash = '#/account'
    const local = freshUserStore()
    window.localStorage.setItem('nodal-user', JSON.stringify({ saved: [], feedback: { x: { memo: '架空のめも' } } }))
    window.localStorage.setItem('nodal-feed-seen', JSON.stringify({ feed: '2026-12-01T00:00:00.000Z', vuln: null }))
    render(<App backend={backend} userStore={local} />)
    await waitForHeading('プロフィール')
    expect(await screen.findByText('1件')).toBeInTheDocument()
    expect(screen.getByText('保存はアカウントに残り、ほかの端末でも見られます。ログアウトすると、この端末に残した記録は消えます。')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'ログアウト' }))
    await waitForHeading('ログイン')
    expect(window.localStorage.getItem('nodal-user')).toBeNull()
    expect(window.localStorage.getItem('nodal-feed-seen')).toBeNull()
    // アカウントの保存は残る
    expect(backend.account.saved).toEqual([firstId])
  })

  it('TST-PREF-08 アカウントへ移せていない端末の保存だけは、ログアウトでも残す(前の版の評価・メモは消す)', async () => {
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items), savesFail: true })
    window.location.hash = '#/account'
    window.localStorage.clear()
    window.localStorage.setItem('nodal-user', JSON.stringify({ saved: ['x'], feedback: { x: { memo: '架空のめも' } } }))
    window.localStorage.setItem('nodal-feed-seen', JSON.stringify({ feed: '2026-12-01T00:00:00.000Z', vuln: null }))
    const { createLocalUserStore } = await import('./data/userStore.ts')
    render(<App backend={backend} userStore={createLocalUserStore(window.localStorage)} />)
    await waitForHeading('プロフィール')
    await waitFor(() => {
      expect(backend.saves.importIds).toHaveBeenCalled()
    })
    fireEvent.click(screen.getByRole('button', { name: 'ログアウト' }))
    await waitForHeading('ログイン')
    expect(JSON.parse(window.localStorage.getItem('nodal-user') ?? '{}')).toEqual({ saved: ['x'], feedback: {} })
    expect(window.localStorage.getItem('nodal-feed-seen')).toBeNull()
  })

  it('TST-PREF-08 セッションが切れて(ほかのタブでのログアウトなど)ログイン画面に戻ったときも消す', async () => {
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) })
    window.location.hash = ''
    const local = freshUserStore()
    window.localStorage.setItem('nodal-user', JSON.stringify({ saved: [], feedback: { x: { memo: '架空のめも' } } }))
    window.localStorage.setItem('nodal-feed-seen', JSON.stringify({ feed: '2026-12-01T00:00:00.000Z', vuln: null }))
    render(<App backend={backend} userStore={local} />)
    await waitForHeading('今日のニュース')
    const onChange = backend.auth.watchSession.mock.calls[0]?.[0]
    act(() => {
      onChange?.('signed-out', null, null)
    })
    await waitForHeading('ログイン')
    expect(window.localStorage.getItem('nodal-user')).toBeNull()
    expect(window.localStorage.getItem('nodal-feed-seen')).toBeNull()
  })

  it('Supabase モードでないときは、設定の画面にログアウトのボタンを出さない', async () => {
    window.location.hash = '#/settings'
    render(<App load={() => Promise.resolve(fullSample)} userStore={freshUserStore()} />)
    await waitForHeading('設定')
    expect(screen.getByText('ログインしていません。見本のデータを表示しています。')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'ログアウト' })).not.toBeInTheDocument()
  })
})

describe('Supabase モード:開いた記事の記録(詳細設計 7.5)', () => {
  it('TST-PREF-13 詳細を開くと1回だけ記録し、移った記事も記録する。一覧では記録しない', async () => {
    const [first, second] = fullSample.items
    if (first === undefined || second === undefined) throw new Error('見本が足りません')
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend, '')
    await waitForHeading('今日のニュース')
    expect(backend.opens.record).not.toHaveBeenCalled()

    act(() => {
      window.location.hash = `#/item/${first.id}`
    })
    await waitFor(() => {
      expect(backend.opens.record).toHaveBeenCalledWith(first.id)
    })
    act(() => {
      window.location.hash = `#/item/${second.id}`
    })
    await waitFor(() => {
      expect(backend.opens.record).toHaveBeenCalledWith(second.id)
    })
    act(() => {
      window.location.hash = `#/item/${first.id}`
    })
    await screen.findByRole('heading', { level: 1, name: first.title })
    expect(backend.opens.record).toHaveBeenCalledTimes(2)
  })

  it('TST-PREF-13 記録に失敗しても画面には何も出さない', async () => {
    const [first] = fullSample.items
    if (first === undefined) throw new Error('見本が足りません')
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) })
    backend.opens.record.mockImplementation(() => Promise.reject(new Error('x')))
    renderSupabase(backend, `#/item/${first.id}`)
    await screen.findByRole('heading', { level: 1, name: first.title })
    await waitFor(() => {
      expect(backend.opens.record).toHaveBeenCalledTimes(1)
    })
    expect(screen.queryByText(/記録/)).not.toBeInTheDocument()
  })

  it('TST-PREF-14 「保存と記録をすべて削除」で、記録も消す', async () => {
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items), accountSaved: [] })
    backend.account.opened.push('x')
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderSupabase(backend, '#/account')
    await waitForHeading('プロフィール')
    fireEvent.click(screen.getByRole('button', { name: '保存と記録をすべて削除' }))
    await waitFor(() => {
      expect(backend.opens.removeAll).toHaveBeenCalledTimes(1)
    })
    expect(backend.account.opened).toEqual([])
    confirm.mockRestore()
  })
})

describe('Supabase モード:メールを使わないログイン(詳細設計 9.3)', () => {
  const app = { id: 'factor-1', name: 'iPhone', verified: true }

  async function signInWithPassword(password = 'correct horse battery staple') {
    await waitForHeading('ログイン')
    fireEvent.change(screen.getByLabelText('メールアドレスまたはアカウント名'), { target: { value: ' owner@example.com ' } })
    fireEvent.change(screen.getByLabelText('パスワード'), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: 'ログイン' }))
  }

  it('TST-AUTH2-05 認証アプリが無ければ、パスワードだけでホームが出る', async () => {
    const backend = mockBackend({ loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend)
    await signInWithPassword()
    expect(await waitForHeading('今日のニュース')).toBeInTheDocument()
    expect(backend.auth.signInWithPassword).toHaveBeenCalledWith('owner@example.com', 'correct horse battery staple')
    expect(backend.auth.sendCode).not.toHaveBeenCalled()
  })

  it('TST-AUTH2-05 認証アプリがあれば6桁の画面になり、正しい6桁でデータが出る。違えば知らせ、データは読まない', async () => {
    const backend = mockBackend({ factors: [app], loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend)
    await signInWithPassword()
    const totp = await screen.findByLabelText('確認コード')
    expect(totp).toHaveAttribute('autocomplete', 'one-time-code')
    expect(backend.loadItems).not.toHaveBeenCalled()
    fireEvent.change(totp, { target: { value: '000000' } })
    fireEvent.click(screen.getByRole('button', { name: '確認' }))
    expect(await screen.findByText('コードが違うか、期限が切れています。')).toHaveAttribute('aria-live', 'polite')
    expect(backend.loadItems).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('確認コード'), { target: { value: MOCK_TOTP } })
    fireEvent.click(screen.getByRole('button', { name: '確認' }))
    expect(await waitForHeading('今日のニュース')).toBeInTheDocument()
  })

  it('TST-AUTH2-05 パスワードが違えば知らせ、欄を空にする', async () => {
    const backend = mockBackend({ passwordResult: { ok: false, reason: 'invalid-credentials', code: 'invalid_credentials' } })
    renderSupabase(backend)
    await signInWithPassword('wrong')
    expect(await screen.findByText('アカウントかパスワードが違います。')).toHaveAttribute('aria-live', 'polite')
    expect(screen.getByLabelText('パスワード')).toHaveValue('')
  })

  it('TST-AUTH2-06 メールの予備で入っても、認証アプリがあれば6桁を求める', async () => {
    const backend = mockBackend({ factors: [app], loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend)
    await waitForHeading('ログイン')
    fireEvent.click(screen.getByRole('button', { name: 'メールで確認コードを受け取る' }))
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'owner@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: '確認コードを送信' }))
    fireEvent.change(await screen.findByLabelText('確認コード'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'ログイン' }))
    expect(await screen.findByLabelText('確認コード')).toBeInTheDocument()
    expect(backend.loadItems).not.toHaveBeenCalled()
  })

  it('TST-AUTH2-06 2段目待ちで開き直すと6桁の欄から始まり、「ログイン画面に戻る」でログアウトする', async () => {
    const backend = mockBackend({ factors: [app], secondStep: true })
    renderSupabase(backend)
    expect(await screen.findByLabelText('確認コード')).toBeInTheDocument()
    expect(backend.loadItems).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'ログイン画面に戻る' }))
    expect(await screen.findByLabelText('パスワード')).toBeInTheDocument()
    expect(backend.auth.signOut).toHaveBeenCalled()
  })

  it('TST-AUTH2-05 段が分からないとき(needsSecondStep が true)は6桁の欄に倒し、データは読まない', async () => {
    const backend = mockBackend({ loadItems: () => Promise.resolve(fullSample.items) })
    // 1段目は通ったが、見張りの知らせが来ず、段の問い合わせは「2段目が要る」(失敗時の安全側)
    backend.auth.signInWithPassword.mockResolvedValueOnce({ ok: true })
    backend.auth.needsSecondStep.mockResolvedValueOnce(true)
    renderSupabase(backend)
    await signInWithPassword()
    expect(await screen.findByLabelText('確認コード')).toBeInTheDocument()
    expect(backend.loadItems).not.toHaveBeenCalled()
  })
})
