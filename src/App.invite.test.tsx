// 知人の招待(docs/design-review/2026-12-13-invite.md)の画面の試験。Backend はモックで、通信はしない。値はすべて架空
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { App } from './App.tsx'
import { MOCK_INVITE_CODE, MOCK_TOTP, mockBackend } from './test/mockBackend.ts'
import { freshUserStore, waitForHeading } from './test/renderApp.tsx'
import { fullSample } from './test/sampleData.ts'

const PASSWORD = 'correct horse battery staple'

function renderSupabase(backend: ReturnType<typeof mockBackend>, hash = '') {
  window.location.hash = hash
  render(<App backend={backend} userStore={freshUserStore()} />)
}

afterEach(() => {
  vi.restoreAllMocks()
  window.location.hash = ''
})

function fillInvite(account: string, password = PASSWORD, confirm = password) {
  fireEvent.change(screen.getByLabelText('アカウント名'), { target: { value: account } })
  fireEvent.change(screen.getByLabelText('パスワード'), { target: { value: password } })
  fireEvent.change(screen.getByLabelText('パスワードをもう一度'), { target: { value: confirm } })
  fireEvent.click(screen.getByRole('button', { name: 'アカウントを作成' }))
}

describe('招待の受け取り', () => {
  it('招待の URL で開くと作成の画面が出て、URL からコードが消える。作ると認証アプリの登録を求め、済むとホームが出る', async () => {
    const backend = mockBackend({ membership: null, loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend, `#/invite/${MOCK_INVITE_CODE}`)
    expect(await waitForHeading('アカウントを作成')).toBeInTheDocument()
    expect(window.location.hash).toBe('#/home')
    fillInvite(' Taro_1 ')
    await waitFor(() => {
      expect(backend.auth.signUpWithInvite).toHaveBeenCalledWith('taro_1', PASSWORD, MOCK_INVITE_CODE)
    })
    // 招待で入った人は、認証アプリの登録が済むまでニュースを読まない
    expect(await waitForHeading('認証アプリを登録')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'ログインとセキュリティに戻る' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'キャンセル' })).not.toBeInTheDocument()
    expect(backend.loadItems).not.toHaveBeenCalled()
    fireEvent.change(await screen.findByLabelText('アプリに表示された6桁のコード'), { target: { value: MOCK_TOTP } })
    fireEvent.click(screen.getByRole('button', { name: '登録を確認' }))
    // 登録の最後:ホーム画面に追加の案内を挟んでから、ニュースへ
    expect(await waitForHeading('登録が済みました')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'ホーム画面に追加' })).toBeInTheDocument()
    expect(backend.loadItems).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'ニュースを読む' }))
    expect(await waitForHeading('今日のニュース')).toBeInTheDocument()
  })

  it('アカウント名・パスワードの形が違えば送らずに知らせる', async () => {
    const backend = mockBackend({ membership: null })
    renderSupabase(backend, `#/invite/${MOCK_INVITE_CODE}`)
    await waitForHeading('アカウントを作成')
    fillInvite('ab')
    expect(await screen.findByText('アカウント名は英小文字・数字・_ の3〜20字にしてください。')).toBeInTheDocument()
    fillInvite('taro', 'short')
    expect(await screen.findByText('パスワードは8文字以上にしてください。')).toBeInTheDocument()
    fillInvite('taro', PASSWORD, `${PASSWORD}!`)
    expect(await screen.findByText('確認用のパスワードが一致しません。')).toBeInTheDocument()
    fillInvite('taro', 'ILoveYou', 'ILoveYou')
    expect(await screen.findByText('このパスワードはよく使われているため使えません。別のパスワードにしてください。')).toBeInTheDocument()
    expect(backend.auth.signUpWithInvite).not.toHaveBeenCalled()
  })

  it('使えない招待・使われているアカウント名は、それぞれの文で知らせる', async () => {
    const backend = mockBackend({ membership: null })
    backend.auth.signUpWithInvite
      .mockResolvedValueOnce({ ok: false, reason: 'unknown', code: 'unexpected_failure' })
      .mockResolvedValueOnce({ ok: false, reason: 'unknown', code: 'user_already_exists' })
    renderSupabase(backend, `#/invite/${MOCK_INVITE_CODE}`)
    await waitForHeading('アカウントを作成')
    fillInvite('taro')
    expect(await screen.findByText(/^この招待は使えません。/)).toBeInTheDocument()
    fillInvite('taro')
    expect(await screen.findByText('このアカウント名はすでに使われています。別の名前にしてください。')).toBeInTheDocument()
  })

  it('形の違うコードの URL はログイン画面になり、「ログイン」でも戻れる', async () => {
    renderSupabase(mockBackend(), '#/invite/not-a-code')
    expect(await waitForHeading('ログイン')).toBeInTheDocument()
    expect(window.location.hash).toBe('#/home')
  })

  it('作成の画面から「アカウントをお持ちの方はログイン」でログイン画面へ', async () => {
    renderSupabase(mockBackend(), `#/invite/${MOCK_INVITE_CODE}`)
    await waitForHeading('アカウントを作成')
    fireEvent.click(screen.getByRole('button', { name: 'アカウントをお持ちの方はログイン' }))
    expect(await waitForHeading('ログイン')).toBeInTheDocument()
  })
})

describe('アカウント名でのログイン', () => {
  it('@ の無い値はアカウント名として内部のメールアドレスにして送る', async () => {
    const backend = mockBackend({ loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend)
    await waitForHeading('ログイン')
    fireEvent.change(screen.getByLabelText('メールアドレスまたはアカウント名'), { target: { value: ' Taro ' } })
    fireEvent.change(screen.getByLabelText('パスワード'), { target: { value: PASSWORD } })
    fireEvent.click(screen.getByRole('button', { name: 'ログイン' }))
    await waitFor(() => {
      expect(backend.auth.signInWithPassword).toHaveBeenCalledWith('taro@nodal.invalid', PASSWORD)
    })
  })

  it('招待で入った人が認証アプリを登録しないままなら、ログインの後に登録の画面を出す', async () => {
    const backend = mockBackend({ signedIn: true, membership: { isOwner: false, mfaRequired: true } })
    renderSupabase(backend)
    expect(await waitForHeading('認証アプリを登録')).toBeInTheDocument()
    expect(backend.loadItems).not.toHaveBeenCalled()
    // 出口:ここでログアウトできる(共有の端末で次の人に登録させない)
    fireEvent.click(screen.getByRole('button', { name: 'ログアウト' }))
    expect(await waitForHeading('ログイン')).toBeInTheDocument()
    expect(backend.auth.signOut).toHaveBeenCalled()
  })

  it('オーナーがログアウトし、招待で入った人がログインしたら、確かめ直して登録の画面を出す', async () => {
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend, '#/account')
    expect(await waitForHeading('プロフィール')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Invites' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'ログアウト' }))
    await waitForHeading('ログイン')
    backend.member.value = { isOwner: false, mfaRequired: true }
    fireEvent.change(screen.getByLabelText('メールアドレスまたはアカウント名'), { target: { value: 'taro' } })
    fireEvent.change(screen.getByLabelText('パスワード'), { target: { value: PASSWORD } })
    fireEvent.click(screen.getByRole('button', { name: 'ログイン' }))
    expect(await waitForHeading('認証アプリを登録')).toBeInTheDocument()
  })
})

describe('招待とログインの確かめの例外', () => {
  it('ログイン画面を開いたまま招待の URL に移っても、作成の画面になり URL からコードが消える', async () => {
    const backend = mockBackend({ membership: null })
    renderSupabase(backend)
    await waitForHeading('ログイン')
    window.location.hash = `#/invite/${MOCK_INVITE_CODE}`
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(await screen.findByLabelText('アカウント名')).toBeInTheDocument()
    expect(document.title).not.toContain('ログイン')
    expect(window.location.hash).toBe('#/home')
  })

  it('形の違う招待のパス(末尾の / や ? 付き)に移っても、作成の画面は出さずに URL から消す', async () => {
    const backend = mockBackend({ membership: null })
    renderSupabase(backend)
    await waitForHeading('ログイン')
    for (const hash of [`#/invite/${MOCK_INVITE_CODE}/`, `#/invite/${MOCK_INVITE_CODE}?x=1`]) {
      window.location.hash = hash
      window.dispatchEvent(new HashChangeEvent('hashchange'))
      expect(window.location.hash).toBe('#/home')
    }
    expect(await waitForHeading('ログイン')).toBeInTheDocument()
    expect(screen.queryByLabelText('アカウント名')).not.toBeInTheDocument()
  })

  it('本人の行を読めないときは、行なしと同じに進めず、読み直しとログアウトを出す。読み直すとオーナーの Invites が出る', async () => {
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) })
    backend.member.fail = true
    renderSupabase(backend, '#/account')
    expect(await screen.findByRole('alert')).toHaveTextContent('データを読み込めませんでした')
    expect(backend.loadItems).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'ログアウト' })).toBeInTheDocument()
    backend.member.fail = false
    fireEvent.click(screen.getByRole('button', { name: 'もう一度読み込む' }))
    expect(await waitForHeading('プロフィール')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Invites' })).toBeInTheDocument()
  })
})

describe('オーナーの招待の画面', () => {
  it('オーナーには Invites が出て、招待を作ると QR とリンクのコピーが出る。一覧に未使用で並び、取り消せる', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const backend = mockBackend({ signedIn: true, loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend, '#/account/invites')
    expect(await waitForHeading('招待')).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'アカウントの区分' })
    expect(within(nav).getByRole('link', { name: 'Invites' })).toHaveAttribute('aria-current', 'page')
    fireEvent.change(screen.getByLabelText('相手のメモ'), { target: { value: '山田さん' } })
    fireEvent.click(screen.getByRole('button', { name: '招待を作る' }))
    expect(await screen.findByRole('img', { name: '招待の QR コード' })).toBeInTheDocument()
    expect(backend.invites.create).toHaveBeenCalledWith('山田さん')
    // コードは画面の文字としては出さない(QR とコピーだけ)
    expect(screen.queryByText(new RegExp(MOCK_INVITE_CODE))).not.toBeInTheDocument()
    const list = await screen.findByRole('list', { name: '作った招待' })
    expect(within(list).getByText('山田さん')).toBeInTheDocument()
    expect(within(list).getByText(/^未使用/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    expect(screen.queryByRole('img', { name: '招待の QR コード' })).not.toBeInTheDocument()
    fireEvent.click(within(list).getByRole('button', { name: '取り消す' }))
    expect(await within(await screen.findByRole('list', { name: '作った招待' })).findByText('取り消し')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: '利用者' })).getByText('あなた')).toBeInTheDocument()
  })

  it('知人には Invites を出さず、#/account/invites はプロフィールになる', async () => {
    const backend = mockBackend({ signedIn: true, membership: { isOwner: false, mfaRequired: false }, loadItems: () => Promise.resolve(fullSample.items) })
    renderSupabase(backend, '#/account/invites')
    expect(await waitForHeading('プロフィール')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Invites' })).not.toBeInTheDocument()
    expect(backend.invites.list).not.toHaveBeenCalled()
  })
})
