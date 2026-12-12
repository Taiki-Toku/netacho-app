// アカウントの保存の置き場の試験(詳細設計 7.3)。Backend はモックで、通信はしない
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockBackend } from '../test/mockBackend.ts'
import { createRemoteUserStore, MESSAGES } from './remoteUserStore.ts'
import { createLocalUserStore } from './userStore.ts'

function seedDevice(saved: string[], feedback: Record<string, unknown> = {}) {
  window.localStorage.setItem('nodal-user', JSON.stringify({ saved, feedback }))
}

function setup(options: Parameters<typeof mockBackend>[0] = {}) {
  const backend = mockBackend(options)
  const local = createLocalUserStore(window.localStorage)
  const notify = vi.fn<(message: string) => void>()
  const store = createRemoteUserStore(backend.saves, local, notify)
  return { backend, local, notify, store }
}

describe('アカウントの保存(remoteUserStore)', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('TST-PREF-06 読み込むとアカウントの保存が出る。付け外しはすぐ画面に出て、アカウントに書く', async () => {
    const { backend, store } = setup({ accountSaved: ['a', 'b'] })
    await store.start()
    expect(store.getState().saved).toEqual(['a', 'b'])
    expect(store.toggleSaved('c')).toBe(true)
    expect(store.toggleSaved('a')).toBe(false)
    expect(store.getState().saved).toEqual(['b', 'c'])
    await vi.waitFor(() => {
      expect(backend.account.saved).toEqual(['b', 'c'])
    })
    // 端末の localStorage には保存を書かない
    expect(window.localStorage.getItem('nodal-user')).toBeNull()
  })

  it('TST-PREF-06 書き込みに失敗したら画面を元に戻し、知らせる', async () => {
    const { backend, notify, store } = setup({ accountSaved: ['a'] })
    await store.start()
    backend.account.fail = true
    expect(store.toggleSaved('b')).toBe(true)
    expect(store.getState().saved).toEqual(['a', 'b'])
    await vi.waitFor(() => {
      expect(store.getState().saved).toEqual(['a'])
    })
    expect(notify).toHaveBeenCalledWith(MESSAGES.toggleFailed)
  })

  it('TST-PREF-06 読み込みの前に付け外ししたものは、読み込んだ一覧に重ねる', async () => {
    const { store } = setup({ accountSaved: ['a'] })
    store.toggleSaved('b')
    const started = store.start()
    await started
    expect(store.getState().saved).toEqual(['a', 'b'])
  })

  it('TST-PREF-07 端末の保存を移し、移せたら端末の保存だけを消す(前の版の評価・メモは残す)', async () => {
    seedDevice(['x', 'a'], { x: { rating: 'good', memo: '架空のめも' } })
    const { backend, local, notify, store } = setup({ accountSaved: ['a'] })
    await store.start()
    expect(backend.saves.importIds).toHaveBeenCalledWith(['x', 'a'])
    expect(store.getState().saved).toEqual(['a', 'x'])
    expect(local.getState()).toEqual({ saved: [], feedback: { x: { rating: 'good', memo: '架空のめも' } } })
    expect(store.getState().feedback).toEqual({ x: { rating: 'good', memo: '架空のめも' } })
    // 知らせは実際に入った件数(a は保存済み)
    expect(notify).toHaveBeenCalledWith(MESSAGES.imported(1))
    // start を何度呼んでも、移すのも読むのも1回(StrictMode の2回の呼び出し)
    await Promise.all([store.start(), store.start()])
    expect(backend.saves.importIds).toHaveBeenCalledTimes(1)
    expect(backend.saves.list).toHaveBeenCalledTimes(1)
  })

  it('TST-PREF-07 500 件ずつに分けて移す', async () => {
    seedDevice(Array.from({ length: 1001 }, (_, i) => `id-${i}`))
    const { backend, store } = setup()
    await store.start()
    expect(backend.saves.importIds.mock.calls.map(([ids]) => ids.length)).toEqual([500, 500, 1])
  })

  it('TST-PREF-07 移せなかったら端末の保存を残し、知らせる', async () => {
    seedDevice(['x'])
    const { local, notify, store } = setup({ savesFail: true })
    await store.start()
    expect(local.getState().saved).toEqual(['x'])
    expect(notify).toHaveBeenCalledWith(MESSAGES.importFailed)
    expect(notify).toHaveBeenCalledWith(MESSAGES.loadFailed)
  })

  it('TST-PREF-09 読み込みの途中ですべて削除したら、あとから届いた一覧で保存を戻さない', async () => {
    const { store } = setup({ accountSaved: ['a'] })
    const started = store.start()
    store.clear()
    await started
    expect(store.getState().saved).toEqual([])
  })

  it('TST-PREF-09 すべて削除はアカウントの保存と端末の置き場を消す', async () => {
    seedDevice([], { x: { memo: '架空のめも' } })
    const { backend, store } = setup({ accountSaved: ['a', 'b'] })
    await store.start()
    store.clear()
    expect(store.getState()).toEqual({ saved: [], feedback: {} })
    expect(window.localStorage.getItem('nodal-user')).toBeNull()
    await vi.waitFor(() => {
      expect(backend.account.saved).toEqual([])
    })
  })
})
