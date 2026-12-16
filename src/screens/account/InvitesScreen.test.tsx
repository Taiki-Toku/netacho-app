import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { InvitesApi } from '../../data/backend.ts'
import { InvitesScreen, shortTime } from './InvitesScreen.tsx'

const failure = '処理できませんでした。しばらく待ってから、もう一度試してください。'
const permission = '招待を使うには、認証アプリを登録し、ログインのときに確認コードを入力してください。'
const date = '2026-12-16T00:00:00Z'

function fakeInvites() {
  return {
    create: vi.fn<InvitesApi['create']>().mockResolvedValue('a'.repeat(64)),
    list: vi.fn<InvitesApi['list']>().mockResolvedValue([
      { id: 'invite-1', note: '', status: 'unused', createdAt: date, expiresAt: '2026-12-19T00:00:00Z', account: null },
    ]),
    members: vi.fn<InvitesApi['members']>().mockResolvedValue([
      { userId: 'member-1', account: 'sample', joinedAt: date, isOwner: false },
    ]),
    revoke: vi.fn<InvitesApi['revoke']>().mockResolvedValue(true),
    remove: vi.fn<InvitesApi['remove']>().mockResolvedValue(true),
  } satisfies InvitesApi
}

function button(name: string) {
  return screen.getByRole('button', { name })
}

async function show(invites = fakeInvites()) {
  render(<InvitesScreen invites={invites} />)
  await screen.findByText('メモなし')
}

function expectEmptyLists() {
  expect(screen.getByText('まだありません。')).toBeInTheDocument()
  expect(screen.getByRole('list', { name: '利用者' })).toBeEmptyDOMElement()
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('招待の画面', () => {
  it.each([
    ['list', '通信失敗', failure],
    ['members', '権限不足 (42501)', permission],
  ] as const)('TST-INV-11 %s の初回読み込みに失敗すると両方の一覧を空にする', async (method, message, notice) => {
    const invites = fakeInvites()
    invites[method].mockRejectedValue(new Error(message))
    render(<InvitesScreen invites={invites} />)
    expect(await screen.findByText(notice)).toBeInTheDocument()
    expectEmptyLists()
  })

  it('TST-INV-11 取り消し後の再読み込みに失敗すると古い行を消す', async () => {
    const invites = fakeInvites()
    await show(invites)
    invites.list.mockRejectedValue(new Error('通信失敗'))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(button('取り消す'))
    expect(await screen.findByText(failure)).toBeInTheDocument()
    expectEmptyLists()
  })

  it('TST-INV-11 メモは前後の空白を除いて40文字まで送り、作成失敗時はQRを出さない', async () => {
    const invites = fakeInvites()
    invites.create.mockRejectedValue(new Error('作成失敗'))
    await show(invites)
    const input = screen.getByLabelText('相手のメモ')
    expect(input).toHaveAttribute('maxlength', '40')
    const note = 'あ'.repeat(40)
    fireEvent.change(input, { target: { value: ' ' + note + 'い ' } })
    fireEvent.click(button('招待を作る'))
    expect(await screen.findByText(failure)).toBeInTheDocument()
    expect(invites.create).toHaveBeenCalledWith(note)
    expect(screen.queryByRole('img', { name: '招待の QR コード' })).toBeNull()
    expect(button('招待を作る')).toBeEnabled()
  })

  it.each(['未対応', '書き込み拒否'])('TST-INV-11 クリップボードが%sならQRを案内する', async (reason) => {
    await show()
    fireEvent.click(button('招待を作る'))
    const copy = await screen.findByRole('button', { name: 'リンクをコピー' })
    const clipboard = reason === '未対応' ? undefined : { writeText: () => Promise.reject(new Error('拒否')) }
    vi.stubGlobal('navigator', { clipboard })
    fireEvent.click(copy)
    expect(await screen.findByText('コピーできませんでした。QR コードを読み取ってもらってください。')).toBeInTheDocument()
    expect(copy).toHaveTextContent('リンクをコピー')
  })

  it('TST-INV-11 コピー成功の表示は3秒で元に戻る', async () => {
    await show()
    fireEvent.click(button('招待を作る'))
    const copy = await screen.findByRole('button', { name: 'リンクをコピー' })
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.resolve() } })
    vi.useFakeTimers()
    fireEvent.click(copy)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(copy).toHaveTextContent('コピーしました')
    act(() => { vi.advanceTimersByTime(2999) })
    expect(copy).toHaveTextContent('コピーしました')
    act(() => { vi.advanceTimersByTime(1) })
    expect(copy).toHaveTextContent('リンクをコピー')
  })

  it.each([
    ['取り消す', 'revoke', 'invite-1'],
    ['外す', 'remove', 'member-1'],
  ] as const)('TST-INV-11 「%s」の確認を断ると処理せず、承諾後の失敗は知らせる', async (label, method, id) => {
    const invites = fakeInvites()
    invites[method].mockRejectedValue(new Error('通信失敗'))
    await show(invites)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
    fireEvent.click(button(label))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(invites[method]).not.toHaveBeenCalled()
    fireEvent.click(button(label))
    expect(await screen.findByText(failure)).toBeInTheDocument()
    expect(invites[method]).toHaveBeenCalledWith(id)
    expect(button(label)).toBeEnabled()
  })

  it('TST-INV-11 すでに取り消せない招待はその旨を知らせる', async () => {
    const invites = fakeInvites()
    invites.revoke.mockResolvedValue(false)
    await show(invites)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(button('取り消す'))
    expect(await screen.findByText('この招待はもう取り消せません。')).toBeInTheDocument()
  })

  it.each([
    [true, 'sample を外しました。'],
    [false, '外せませんでした。'],
  ] as const)('TST-INV-11 利用者を外す処理中は操作を止め、結果が%sのときの文を出す', async (done, notice) => {
    const invites = fakeInvites()
    invites.remove.mockResolvedValue(done)
    await show(invites)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(button('外す'))
    const actions = ['招待を作る', '取り消す', '外す'].map(button)
    for (const action of actions) expect(action).toBeDisabled()
    expect(await screen.findByText(notice)).toBeInTheDocument()
    for (const action of actions) expect(action).toBeEnabled()
  })

  it('TST-INV-11 日時を日本時間の翌日に変換し、壊れた日時は空にする', () => {
    expect(shortTime('2026-12-15T16:05:00Z')).toBe('12/16 01:05')
    expect(shortTime('invalid')).toBe('')
  })
})
