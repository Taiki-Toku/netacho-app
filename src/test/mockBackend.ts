// Supabase モードの試験用の Backend。通信はせず、ログインの状態とネタ・公式フィードの一覧を手元で持つ
import { vi } from 'vitest'
import type { AuthApi, AuthResult, Backend, OpensApi, SavesApi } from '../data/backend.ts'
import type { FeedEntry, Item } from '../data/types.ts'

interface MockOptions {
  signedIn?: boolean
  loadItems?: () => Promise<Item[]>
  loadFeed?: () => Promise<FeedEntry[]>
  verifyResult?: AuthResult
  /** ログイン中の人のメールアドレス(架空) */
  email?: string
  /** アカウントに最初からある保存(保存した順) */
  accountSaved?: string[]
  /** true なら保存の読み書きがすべて失敗する */
  savesFail?: boolean
}

export function mockBackend({
  signedIn = false,
  loadItems = () => Promise.resolve([]),
  loadFeed = () => Promise.resolve([]),
  verifyResult = { ok: true },
  email = 'owner@example.com',
  accountSaved = [],
  savesFail = false,
}: MockOptions = {}) {
  // アカウントの保存(user_saves の代わり。本人の行だけ)
  const account = { saved: [...accountSaved], fail: savesFail, opened: [] as string[] }
  function guard(): Promise<void> {
    return account.fail ? Promise.reject(new Error('保存を読み書きできませんでした')) : Promise.resolve()
  }
  const saves = {
    list: vi.fn<SavesApi['list']>(() => guard().then(() => [...account.saved])),
    add: vi.fn<SavesApi['add']>((id) =>
      guard().then(() => {
        if (!account.saved.includes(id)) account.saved.push(id)
      }),
    ),
    remove: vi.fn<SavesApi['remove']>((id) =>
      guard().then(() => {
        account.saved = account.saved.filter((other) => other !== id)
      }),
    ),
    removeAll: vi.fn<SavesApi['removeAll']>(() =>
      guard().then(() => {
        account.saved = []
      }),
    ),
    importIds: vi.fn<SavesApi['importIds']>((ids) =>
      guard().then(() => {
        const added = ids.filter((id, index) => !account.saved.includes(id) && ids.indexOf(id) === index)
        account.saved.push(...added)
        return added.length
      }),
    ),
  }
  let current = signedIn
  let listener: ((signedIn: boolean, email: string | null) => void) | undefined
  function set(value: boolean) {
    current = value
    listener?.(value, value ? email : null)
  }
  const opens = {
    record: vi.fn<OpensApi['record']>((id) =>
      guard().then(() => {
        account.opened.push(id)
      }),
    ),
    removeAll: vi.fn<OpensApi['removeAll']>(() =>
      guard().then(() => {
        account.opened = []
      }),
    ),
  }
  const backend = {
    auth: {
      watchSession: vi.fn((onChange: (signedIn: boolean, email: string | null) => void) => {
        listener = onChange
        onChange(current, current ? email : null)
        return () => {
          listener = undefined
        }
      }),
      sendCode: vi.fn<AuthApi['sendCode']>(() => Promise.resolve({ ok: true })),
      verifyCode: vi.fn<AuthApi['verifyCode']>(() => {
        if (verifyResult.ok) set(true)
        return Promise.resolve(verifyResult)
      }),
      signOut: vi.fn((): Promise<void> => {
        set(false)
        return Promise.resolve()
      }),
    },
    saves,
    opens,
    loadItems: vi.fn(loadItems),
    loadFeed: vi.fn(loadFeed),
  } satisfies Backend
  return Object.assign(backend, { account })
}
