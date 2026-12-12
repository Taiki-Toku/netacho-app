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
  it('TST-AUTH2-07 追加:秘密の文字列と otpauth のリンクを出し、6桁で確定すると一覧に入る', async () => {
    const backend = mockBackend({ signedIn: true })
    render(<LoginMethods auth={backend.auth} />)
    expect(await screen.findByText(/まだありません/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/追加する認証アプリの名前/), { target: { value: ' iPhone ' } })
    fireEvent.click(screen.getByRole('button', { name: '認証アプリを追加' }))
    const link = await screen.findByRole('link', { name: 'この端末の認証アプリで開く' })
    expect(screen.getByRole('img', { name: '認証アプリで読み取る QR コード' }).querySelector('path')?.getAttribute('d')).toBe('M3 3h3v3h-3z')
    expect(link.getAttribute('href')).toMatch(/^otpauth:\/\/totp\//)
    expect(backend.auth.enrollTotp).toHaveBeenCalledWith('iPhone')
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('認証アプリに出た6桁'), { target: { value: '000000' } })
    fireEvent.click(screen.getByRole('button', { name: '確定する' }))
    expect(await screen.findByText(/6桁が違うか/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('認証アプリに出た6桁'), { target: { value: MOCK_TOTP } })
    fireEvent.click(screen.getByRole('button', { name: '確定する' }))
    const list = await screen.findByRole('list', { name: '登録済みの認証アプリ' })
    expect(within(list).getByText('iPhone')).toBeInTheDocument()
    // 確定したら秘密の文字列は画面から消える
    expect(screen.queryByText('JBSWY3DPEHPK3PXP')).not.toBeInTheDocument()
  })

  it('TST-AUTH2-07 otpauth://totp/ でない URI はリンクにしない(秘密の文字列だけ)', async () => {
    const backend = mockBackend({ signedIn: true })
    backend.auth.enrollTotp.mockResolvedValueOnce({ id: 'f', secret: 'ABC', uri: 'javascript:alert(1)', qr: null })
    render(<LoginMethods auth={backend.auth} />)
    fireEvent.change(await screen.findByLabelText(/追加する認証アプリの名前/), { target: { value: 'PC' } })
    fireEvent.click(screen.getByRole('button', { name: '認証アプリを追加' }))
    expect(await screen.findByText('ABC')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('TST-AUTH2-07 秘密の文字列をコピーでき、失敗したら長押しを案内する(QR が読めないときは QR を出さない)', async () => {
    const backend = mockBackend({ signedIn: true })
    backend.auth.enrollTotp.mockResolvedValueOnce({ id: 'f', secret: 'ABC', uri: null, qr: null })
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<LoginMethods auth={backend.auth} />)
    fireEvent.change(await screen.findByLabelText(/追加する認証アプリの名前/), { target: { value: 'PC' } })
    fireEvent.click(screen.getByRole('button', { name: '認証アプリを追加' }))
    const copy = await screen.findByRole('button', { name: '秘密の文字列をコピー' })
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    fireEvent.click(copy)
    expect(await screen.findByText(/コピーしました/)).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith('ABC')
    fireEvent.click(copy)
    expect(await screen.findByText(/長押しして選んでください/)).toBeInTheDocument()
  })

  it('TST-AUTH2-07 外す:確かめてから外し、一覧から消える', async () => {
    const backend = mockBackend({ signedIn: true, factors: [{ id: 'factor-1', name: 'iPhone', verified: true }] })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<LoginMethods auth={backend.auth} />)
    const list = await screen.findByRole('list', { name: '登録済みの認証アプリ' })
    fireEvent.click(within(list).getByRole('button', { name: '外す' }))
    expect(await screen.findByText('認証アプリ「iPhone」を外しました。')).toBeInTheDocument()
    expect(backend.auth.removeTotp).toHaveBeenCalledWith('factor-1')
    expect(screen.queryByRole('list', { name: '登録済みの認証アプリ' })).not.toBeInTheDocument()
  })

  it('TST-AUTH2-08 パスワードは15文字未満では決められず、決めたら欄を空にする', async () => {
    const backend = mockBackend({ signedIn: true })
    render(<LoginMethods auth={backend.auth} />)
    const input = await screen.findByLabelText(/パスワード/)
    expect(input).toHaveAttribute('type', 'password')
    expect(input).toHaveAttribute('autocomplete', 'new-password')
    const button = screen.getByRole('button', { name: 'パスワードを決める' })
    fireEvent.change(input, { target: { value: 'a'.repeat(PASSWORD_MIN_LENGTH - 1) } })
    expect(button).toBeDisabled()
    fireEvent.change(input, { target: { value: 'a'.repeat(PASSWORD_MIN_LENGTH) } })
    fireEvent.click(button)
    expect(await screen.findByText(/パスワードを決めました/)).toBeInTheDocument()
    expect(backend.auth.setPassword).toHaveBeenCalledWith('a'.repeat(PASSWORD_MIN_LENGTH))
    expect(input).toHaveValue('')
  })

  it('TST-AUTH2-08 メールでの確かめ直しが要るときは、その旨を出す', async () => {
    const backend = mockBackend({ signedIn: true })
    backend.auth.setPassword.mockResolvedValueOnce({ ok: false, reason: 'reauth-needed', code: 'reauthentication_needed' })
    render(<LoginMethods auth={backend.auth} />)
    fireEvent.change(await screen.findByLabelText(/パスワード/), { target: { value: 'b'.repeat(PASSWORD_MIN_LENGTH) } })
    fireEvent.click(screen.getByRole('button', { name: 'パスワードを決める' }))
    expect(await screen.findByText(/メールの予備で入り直して/)).toBeInTheDocument()
  })
})
