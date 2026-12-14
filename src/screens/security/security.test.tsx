// ログインとセキュリティのページ(詳細設計 9.3、TST-AUTH2-07・08)
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { hrefFor, parseHash } from '../../app/router.ts'
import { PASSWORD_MIN_LENGTH } from '../../data/backend.ts'
import { MOCK_TOTP, mockBackend } from '../../test/mockBackend.ts'
import { AuthenticatorScreen, factorName } from './AuthenticatorScreen.tsx'
import { PasswordScreen } from './PasswordScreen.tsx'
import { SecurityScreen } from './SecurityScreen.tsx'
import { AccountScreen } from '../account/AccountScreen.tsx'
import type { AccountPage } from '../../app/router.ts'

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

afterEach(() => {
  vi.restoreAllMocks()
  if (originalClipboard === undefined) Reflect.deleteProperty(navigator, 'clipboard')
  else Object.defineProperty(navigator, 'clipboard', originalClipboard)
})

describe('アドレス', () => {
  it('アカウントのページを読み書きできる。前の版の #/settings/security… もアカウントへ', () => {
    expect(parseHash('#/account')).toEqual({ name: 'account', page: 'profile' })
    expect(parseHash('#/account/security')).toEqual({ name: 'account', page: 'security' })
    expect(parseHash('#/account/security/password')).toEqual({ name: 'account', page: 'password' })
    expect(parseHash('#/account/security/authenticator')).toEqual({ name: 'account', page: 'authenticator' })
    expect(parseHash('#/account/security/other')).toEqual({ name: 'account', page: 'security' })
    expect(parseHash('#/account/other')).toEqual({ name: 'account', page: 'profile' })
    expect(parseHash('#/settings/security/password')).toEqual({ name: 'account', page: 'password' })
    expect(parseHash('#/settings/security')).toEqual({ name: 'account', page: 'security' })
    expect(parseHash('#/settings/other')).toEqual({ name: 'settings' })
    expect(hrefFor({ name: 'account', page: 'profile' })).toBe('#/account')
    expect(hrefFor({ name: 'account', page: 'security' })).toBe('#/account/security')
    expect(hrefFor({ name: 'account', page: 'password' })).toBe('#/account/security/password')
  })
})

describe('ログインとセキュリティ', () => {
  it('二段階認証が未登録なら「未登録」と登録の入口を出す', async () => {
    const backend = mockBackend({ signedIn: true })
    render(<SecurityScreen auth={backend.auth} />)
    expect(await screen.findByText('未登録')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /パスワードを再設定/ })).toHaveAttribute('href', '#/account/security/password')
    expect(screen.getByRole('link', { name: /認証アプリを登録/ })).toHaveAttribute('href', '#/account/security/authenticator')
  })

  it('TST-AUTH2-07 削除:確かめてから削除し、一覧から消えて「未登録」になる', async () => {
    const backend = mockBackend({ signedIn: true, factors: [{ id: 'factor-1', name: 'iPhone', verified: true }] })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<SecurityScreen auth={backend.auth} />)
    expect(await screen.findByText('登録済み')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: '登録済みの認証アプリ' })
    fireEvent.click(within(list).getByRole('button', { name: '削除' }))
    expect(await screen.findByText('「iPhone」を削除しました。')).toBeInTheDocument()
    expect(backend.auth.removeTotp).toHaveBeenCalledWith('factor-1')
    expect(await screen.findByText('未登録')).toBeInTheDocument()
  })

  it('TST-AUTH2-07 削除に失敗したら、理由と次にすることを出す', async () => {
    const backend = mockBackend({ signedIn: true, factors: [{ id: 'factor-1', name: 'iPhone', verified: true }] })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    backend.auth.removeTotp
      .mockResolvedValueOnce({ ok: false, reason: 'needs-aal2', code: 'insufficient_aal' })
      .mockResolvedValueOnce({ ok: false, reason: 'unknown', code: 'AuthUnknownError' })
    render(<SecurityScreen auth={backend.auth} />)
    const list = await screen.findByRole('list', { name: '登録済みの認証アプリ' })
    fireEvent.click(within(list).getByRole('button', { name: '削除' }))
    expect(await screen.findByText(/パスワードとコードでログインし直してから/)).toBeInTheDocument()
    fireEvent.click(within(list).getByRole('button', { name: '削除' }))
    expect(await screen.findByText(/エラーコード AuthUnknownError をお知らせください/)).toBeInTheDocument()
  })
})

describe('パスワードを再設定', () => {
  function fill(current: string, next: string, again: string) {
    fireEvent.change(screen.getByLabelText('現在のパスワード'), { target: { value: current } })
    fireEvent.change(screen.getByLabelText('新しいパスワード'), { target: { value: next } })
    fireEvent.change(screen.getByLabelText('新しいパスワードを確認'), { target: { value: again } })
  }

  it('TST-AUTH2-08 現在のパスワードと、8文字以上で一致する新しいパスワードがあるときだけ送れる。送ったら欄を空にする', async () => {
    const backend = mockBackend({ signedIn: true })
    render(<PasswordScreen auth={backend.auth} email="owner@example.com" />)
    expect(screen.getByLabelText('現在のパスワード')).toHaveAttribute('autocomplete', 'current-password')
    expect(screen.getByLabelText('新しいパスワード')).toHaveAttribute('autocomplete', 'new-password')
    expect(document.querySelector('input[autocomplete="username"]')).toHaveValue('owner@example.com')
    const button = screen.getByRole('button', { name: '再設定内容を確認' })
    const good = 'kq7-ndl-'.slice(0, PASSWORD_MIN_LENGTH)
    fill('', good, good)
    expect(button).toBeDisabled()
    fill('old-password', good.slice(1), good.slice(1))
    expect(button).toBeDisabled()
    fill('old-password', good, `${good}x`)
    expect(button).toBeDisabled()
    expect(screen.getByText('新しいパスワードが一致しません。')).toBeInTheDocument()
    fill('old-password', good, good)
    fireEvent.click(button)
    expect(await screen.findByText('パスワードを再設定しました。')).toBeInTheDocument()
    expect(backend.auth.setPassword).toHaveBeenCalledWith(good, 'old-password')
    expect(screen.getByLabelText('現在のパスワード')).toHaveValue('')
    expect(screen.getByLabelText('新しいパスワード')).toHaveValue('')
  })

  it('TST-AUTH2-08 現在のパスワードが違うときは、その旨を出す', async () => {
    const backend = mockBackend({ signedIn: true })
    backend.auth.setPassword.mockResolvedValueOnce({ ok: false, reason: 'wrong-current-password', code: 'current_password_mismatch' })
    render(<PasswordScreen auth={backend.auth} email="owner@example.com" />)
    const good = 'zx4-ndl-'.slice(0, PASSWORD_MIN_LENGTH)
    fill('wrong', good, good)
    fireEvent.click(screen.getByRole('button', { name: '再設定内容を確認' }))
    expect(await screen.findByText('現在のパスワードが正しくありません。')).toBeInTheDocument()
  })

  it('TST-AUTH2-11 よく使われるパスワードは送らずに知らせ、新しいパスワードの欄を空にする(大文字・小文字は区別しない)', async () => {
    const backend = mockBackend({ signedIn: true })
    render(<PasswordScreen auth={backend.auth} email="owner@example.com" />)
    fill('old-password', 'Password1', 'Password1')
    fireEvent.click(screen.getByRole('button', { name: '再設定内容を確認' }))
    expect(await screen.findByText('このパスワードはよく使われているため使えません。別のパスワードにしてください。')).toBeInTheDocument()
    expect(backend.auth.setPassword).not.toHaveBeenCalled()
    expect(screen.getByLabelText('新しいパスワード')).toHaveValue('')
  })
})

describe('認証アプリを登録', () => {
  const now = () => new Date(2026, 11, 12, 19, 5)

  it('名前は登録した日時', () => {
    expect(factorName(now())).toBe('認証アプリ 2026-12-12 19:05')
  })

  it('TST-AUTH2-07 開くと登録を始め、QR とセットアップキーを出す(端末で開くリンクは出さない)。6桁で確認すると登録が終わる', async () => {
    const backend = mockBackend({ signedIn: true })
    render(<AuthenticatorScreen auth={backend.auth} now={now} />)
    const qr = await screen.findByRole('img', { name: '認証アプリで読み取る QR コード' })
    expect(qr.querySelector('path')?.getAttribute('d')).toBe('M3 3h3v3h-3z')
    expect(backend.auth.enrollTotp).toHaveBeenCalledTimes(1)
    expect(backend.auth.enrollTotp).toHaveBeenCalledWith('認証アプリ 2026-12-12 19:05')
    expect(screen.getByText('JBSW Y3DP EHPK 3PXP')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /開く/ })).not.toBeInTheDocument()
    // iPhone のパスワードアプリの手順は畳んで出す(キーは保存済みの項目の「確認コードを設定」から入れる)
    const howto = screen.getByText('iPhone のパスワードアプリで登録する').closest('details')
    expect(howto).not.toBeNull()
    expect(howto?.open).toBe(false)
    expect(howto).toHaveTextContent('「確認コードを設定」')
    const input = screen.getByLabelText('アプリに表示された6桁のコード')
    fireEvent.change(input, { target: { value: '000000' } })
    fireEvent.click(screen.getByRole('button', { name: '登録を確認' }))
    expect(await screen.findByText(/コードが正しくないか/)).toBeInTheDocument()
    fireEvent.change(input, { target: { value: MOCK_TOTP } })
    fireEvent.click(screen.getByRole('button', { name: '登録を確認' }))
    expect(await screen.findByText('認証アプリを登録しました。')).toBeInTheDocument()
    // 確認したらセットアップキーは画面から消える
    expect(screen.queryByText('JBSW Y3DP EHPK 3PXP')).not.toBeInTheDocument()
  })

  it('TST-AUTH2-07 セットアップキーをコピーでき、失敗したらキーを選んで案内する。QR が読めないときは理由を出す', async () => {
    const backend = mockBackend({ signedIn: true })
    backend.auth.enrollTotp.mockResolvedValueOnce({ id: 'f', secret: 'ABCDEFGH', uri: null, qr: null })
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<AuthenticatorScreen auth={backend.auth} now={now} />)
    const copy = await screen.findByRole('button', { name: 'キーをコピー' })
    expect(screen.getByText(/QR コードを表示できませんでした/)).toBeInTheDocument()
    fireEvent.click(copy)
    expect(await screen.findByText(/セットアップキーをコピーしました/)).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith('ABCDEFGH')
    // ボタンの文字でも知らせる(知らせの欄はスマホでは画面の外になりやすい)
    expect(copy).toHaveTextContent('コピーしました')
    fireEvent.click(copy)
    expect(await screen.findByText(/選択したセットアップキーを、端末のメニューからコピーしてください/)).toBeInTheDocument()
    // 成功の直後に失敗しても、ボタンは成功の表示のままにしない
    expect(copy).toHaveTextContent('キーをコピー')
    // 失敗したら、キーの文字を選んだ状態にする
    expect(window.getSelection()?.toString().replace(/\s/g, '')).toBe('ABCDEFGH')
  })

  it('clipboard の無い環境でも、例外にせずキーを選んで案内する', async () => {
    const backend = mockBackend({ signedIn: true })
    backend.auth.enrollTotp.mockResolvedValueOnce({ id: 'f', secret: 'ABCDEFGH', uri: null, qr: null })
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    render(<AuthenticatorScreen auth={backend.auth} now={now} />)
    fireEvent.click(await screen.findByRole('button', { name: 'キーをコピー' }))
    expect(await screen.findByText(/端末のメニューからコピーしてください/)).toBeInTheDocument()
  })

  it('登録を始められないときは、その旨を出す', async () => {
    const backend = mockBackend({ signedIn: true })
    backend.auth.enrollTotp.mockRejectedValueOnce(new Error('x'))
    render(<AuthenticatorScreen auth={backend.auth} now={now} />)
    expect(await screen.findByText(/登録を始められませんでした/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '登録を確認' })).toBeDisabled()
  })
})

describe('下の段の戻る(docs/design-review/2026-12-14-back-link.md)', () => {
  it('パスワードの再設定と認証アプリの登録は、登録前の状態で親へ戻るリンクを1つだけ持ち、見える文字は親の名前、読み上げは「に戻る」まで', () => {
    const backend = mockBackend({ signedIn: true })
    const securityHref = hrefFor({ name: 'account', page: 'security' })
    for (const ui of [<PasswordScreen key="password" auth={backend.auth} email="owner@example.com" />, <AuthenticatorScreen key="authenticator" auth={backend.auth} />]) {
      const { unmount } = render(ui)
      const links = screen.getAllByRole('link', { name: 'ログインとセキュリティに戻る' })
      expect(links).toHaveLength(1)
      expect(links[0]).toHaveTextContent(/^ログインとセキュリティ$/)
      expect(links[0]).toHaveAttribute('href', securityHref)
      unmount()
    }
  })
})

describe('アカウントの区分(スマホの下の段で隠す印)', () => {
  it('パスワードの再設定と認証アプリの登録だけに subPage の印を付け、上の段には付けない(隠すのは CSS の media。見た目はスクリーンショットで確認)', () => {
    const backend = mockBackend({ signedIn: true })
    const account = { email: 'owner@example.com', displayName: null, signOut: () => undefined, auth: backend.auth, invites: null }
    const cases: [AccountPage, boolean][] = [['security', false], ['password', true], ['authenticator', true]]
    for (const [page, sub] of cases) {
      const { container, unmount } = render(<AccountScreen account={account} page={page} />)
      expect(container.firstElementChild?.className.includes('subPage')).toBe(sub)
      unmount()
    }
  })
})
