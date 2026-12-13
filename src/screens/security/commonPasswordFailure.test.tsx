// よく使われるパスワードの一覧を読めなかったとき(TST-AUTH2-11):どちらの画面も送らずに通信の失敗を知らせる
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { mockBackend } from '../../test/mockBackend.ts'
import { InviteScreen } from '../InviteScreen.tsx'
import { PasswordScreen } from './PasswordScreen.tsx'
import type * as CommonPasswords from '../../lib/commonPasswords.ts'

vi.mock('../../lib/commonPasswords.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof CommonPasswords>()),
  isCommonPassword: vi.fn(() => Promise.reject(new Error('chunk'))),
}))

const FAILED = '通信に失敗しました。電波の状態を確かめて、もう一度試してください。'
const GOOD = 'correct horse battery staple'

describe('一覧を読めないとき', () => {
  it('TST-AUTH2-11 パスワードの再設定は送らない', async () => {
    const backend = mockBackend({ signedIn: true })
    render(<PasswordScreen auth={backend.auth} email="owner@example.com" />)
    fireEvent.change(screen.getByLabelText('現在のパスワード'), { target: { value: 'old-password' } })
    fireEvent.change(screen.getByLabelText('新しいパスワード'), { target: { value: GOOD } })
    fireEvent.change(screen.getByLabelText('新しいパスワードを確認'), { target: { value: GOOD } })
    fireEvent.click(screen.getByRole('button', { name: '再設定内容を確認' }))
    expect(await screen.findByText(FAILED)).toBeInTheDocument()
    expect(backend.auth.setPassword).not.toHaveBeenCalled()
  })

  it('TST-AUTH2-11 招待のアカウント作成は送らない', async () => {
    const backend = mockBackend({ membership: null })
    render(<InviteScreen auth={backend.auth} code={'0'.repeat(64)} onCancel={() => undefined} />)
    fireEvent.change(screen.getByLabelText('アカウント名'), { target: { value: 'taro' } })
    fireEvent.change(screen.getByLabelText('パスワード'), { target: { value: GOOD } })
    fireEvent.change(screen.getByLabelText('パスワードをもう一度'), { target: { value: GOOD } })
    fireEvent.click(screen.getByRole('button', { name: 'アカウントを作成' }))
    expect(await screen.findByText(FAILED)).toBeInTheDocument()
    expect(backend.auth.signUpWithInvite).not.toHaveBeenCalled()
  })
})
