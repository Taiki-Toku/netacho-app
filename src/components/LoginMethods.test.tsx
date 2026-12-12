// 設定の画面の「ログインの方法」(詳細設計 9.3、TST-AUTH2-07・08)
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { PASSWORD_MIN_LENGTH } from '../data/backend.ts'
import { MOCK_TOTP, mockBackend } from '../test/mockBackend.ts'
import { LoginMethods } from './LoginMethods.tsx'

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

afterEach(() => {
  vi.restoreAllMocks()
  if (originalClipboard === undefined) Reflect.deleteProperty(navigator, 'clipboard')
  else Object.defineProperty(navigator, 'clipboard', originalClipboard)
})

describe('LoginMethods', () => {
  it('TST-AUTH2-07 追加:QR コードとセットアップキーを出し(端末で開くリンクは出さない)、6桁で確認すると一覧に入る', async () => {
    const backend = mockBackend({ signedIn: true })
    render(<LoginMethods auth={backend.auth} email="owner@example.com" />)
    expect(await screen.findByText(/まだ登録されていません/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('名前'), { target: { value: ' iPhone ' } })
    fireEvent.click(screen.getByRole('button', { name: '認証アプリを追加' }))
    const qr = await screen.findByRole('img', { name: '認証アプリで読み取る QR コード' })
    expect(qr.querySelector('path')?.getAttribute('d')).toBe('M3 3h3v3h-3z')
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(backend.auth.enrollTotp).toHaveBeenCalledWith('iPhone')
    expect(screen.getByText('JBSW Y3DP EHPK 3PXP')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('確認コード'), { target: { value: '000000' } })
    fireEvent.click(screen.getByRole('button', { name: '確認' }))
    expect(await screen.findByText(/コードが正しくないか/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('確認コード'), { target: { value: MOCK_TOTP } })
    fireEvent.click(screen.getByRole('button', { name: '確認' }))
    const list = await screen.findByRole('list', { name: '登録済みの認証アプリ' })
    expect(within(list).getByText('iPhone')).toBeInTheDocument()
    // 確定したら秘密の文字列は画面から消える
    expect(screen.queryByText('JBSW Y3DP EHPK 3PXP')).not.toBeInTheDocument()
  })

  it('TST-AUTH2-07 otpauth://totp/ でない URI はリンクにしない(秘密の文字列だけ)', async () => {
    const backend = mockBackend({ signedIn: true })
    backend.auth.enrollTotp.mockResolvedValueOnce({ id: 'f', secret: 'ABC', uri: 'javascript:alert(1)', qr: null })
    render(<LoginMethods auth={backend.auth} email="owner@example.com" />)
    fireEvent.change(await screen.findByLabelText('名前'), { target: { value: 'PC' } })
    fireEvent.click(screen.getByRole('button', { name: '認証アプリを追加' }))
    expect(await screen.findByText('ABC')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('TST-AUTH2-07 秘密の文字列をコピーでき、失敗したら長押しを案内する(QR が読めないときは QR を出さない)', async () => {
    const backend = mockBackend({ signedIn: true })
    backend.auth.enrollTotp.mockResolvedValueOnce({ id: 'f', secret: 'ABC', uri: null, qr: null })
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<LoginMethods auth={backend.auth} email="owner@example.com" />)
    fireEvent.change(await screen.findByLabelText('名前'), { target: { value: 'PC' } })
    fireEvent.click(screen.getByRole('button', { name: '認証アプリを追加' }))
    const copy = await screen.findByRole('button', { name: 'キーをコピー' })
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.getByText(/QR コードを表示できませんでした/)).toBeInTheDocument()
    fireEvent.click(copy)
    expect(await screen.findByText(/コピーしました/)).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith('ABC')
    fireEvent.click(copy)
    expect(await screen.findByText(/長押しして選択してください/)).toBeInTheDocument()
  })

  it('TST-AUTH2-07 削除:確かめてから削除し、一覧から消える', async () => {
    const backend = mockBackend({ signedIn: true, factors: [{ id: 'factor-1', name: 'iPhone', verified: true }] })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<LoginMethods auth={backend.auth} email="owner@example.com" />)
    const list = await screen.findByRole('list', { name: '登録済みの認証アプリ' })
    fireEvent.click(within(list).getByRole('button', { name: '削除' }))
    expect(await screen.findByText('「iPhone」を削除しました。')).toBeInTheDocument()
    expect(backend.auth.removeTotp).toHaveBeenCalledWith('factor-1')
    expect(screen.queryByRole('list', { name: '登録済みの認証アプリ' })).not.toBeInTheDocument()
  })

  it('TST-AUTH2-08 パスワードは15文字以上で2つの入力が一致したときだけ変更でき、変更したら欄を空にする', async () => {
    const backend = mockBackend({ signedIn: true })
    render(<LoginMethods auth={backend.auth} email="owner@example.com" />)
    const input = await screen.findByLabelText('新しいパスワード')
    const again = screen.getByLabelText('新しいパスワードを再入力')
    expect(input).toHaveAttribute('type', 'password')
    expect(input).toHaveAttribute('autocomplete', 'new-password')
    expect(again).toHaveAttribute('autocomplete', 'new-password')
    // パスワードマネージャーがアカウントを結び付けるための、隠したメールアドレス
    expect(document.querySelector('input[autocomplete="username"]')).toHaveValue('owner@example.com')
    const button = screen.getByRole('button', { name: 'パスワードを変更' })
    const good = 'a'.repeat(PASSWORD_MIN_LENGTH)
    fireEvent.change(input, { target: { value: good.slice(1) } })
    fireEvent.change(again, { target: { value: good.slice(1) } })
    expect(button).toBeDisabled()
    fireEvent.change(input, { target: { value: good } })
    expect(button).toBeDisabled()
    expect(screen.getByText(/2つの入力が一致/).textContent).toContain('まだ満たしていません')
    fireEvent.change(again, { target: { value: good } })
    expect(screen.getByText(/2つの入力が一致/).textContent).toContain('、満たしています')
    // 表示に切り替えると2つとも文字が見える
    fireEvent.click(screen.getByRole('button', { name: '表示' }))
    expect(input).toHaveAttribute('type', 'text')
    expect(again).toHaveAttribute('type', 'text')
    fireEvent.click(button)
    expect(await screen.findByText('パスワードを変更しました。')).toBeInTheDocument()
    expect(backend.auth.setPassword).toHaveBeenCalledWith(good)
    expect(input).toHaveValue('')
    expect(again).toHaveValue('')
    expect(input).toHaveAttribute('type', 'password')
  })

  it('TST-AUTH2-08 メールでの確かめ直しが要るときは、その旨を出す', async () => {
    const backend = mockBackend({ signedIn: true })
    backend.auth.setPassword.mockResolvedValueOnce({ ok: false, reason: 'reauth-needed', code: 'reauthentication_needed' })
    render(<LoginMethods auth={backend.auth} email="owner@example.com" />)
    const value = 'b'.repeat(PASSWORD_MIN_LENGTH)
    fireEvent.change(await screen.findByLabelText('新しいパスワード'), { target: { value } })
    fireEvent.change(screen.getByLabelText('新しいパスワードを再入力'), { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: 'パスワードを変更' }))
    expect(await screen.findByText(/メールのコードでログインし直して/)).toBeInTheDocument()
  })

  it('TST-AUTH2-07 削除に失敗したら、理由と次にすることを出す(2段目が要る・理由の分からない失敗)', async () => {
    const backend = mockBackend({ signedIn: true, factors: [{ id: 'factor-1', name: 'iPhone', verified: true }] })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    backend.auth.removeTotp
      .mockResolvedValueOnce({ ok: false, reason: 'needs-aal2', code: 'insufficient_aal' })
      .mockResolvedValueOnce({ ok: false, reason: 'unknown', code: 'AuthUnknownError' })
    render(<LoginMethods auth={backend.auth} email="owner@example.com" />)
    const list = await screen.findByRole('list', { name: '登録済みの認証アプリ' })
    fireEvent.click(within(list).getByRole('button', { name: '削除' }))
    expect(await screen.findByText(/パスワードとコードでログインし直してから/)).toBeInTheDocument()
    fireEvent.click(within(list).getByRole('button', { name: '削除' }))
    expect(await screen.findByText(/エラーコード AuthUnknownError をお知らせください/)).toBeInTheDocument()
    expect(within(list).getByText('iPhone')).toBeInTheDocument()
  })
})
