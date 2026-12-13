// Supabase モードの試験用の Backend。通信はせず、ログインの状態とネタ・公式フィードの一覧を手元で持つ
import { normalizeDisplayName } from '../data/displayName.ts'
import { vi } from 'vitest'
import type { AuthApi, AuthResult, Backend, InviteRow, InvitesApi, Membership, MemberRow, OpensApi, SavesApi, SessionStatus, TotpFactor } from '../data/backend.ts'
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
  /** パスワードでのログインの結果 */
  passwordResult?: AuthResult
  /** 登録済みの認証アプリ(あれば、1段目のあとは6桁を求める) */
  factors?: TotpFactor[]
  /** 最初の状態を2段目待ちにする(認証アプリがあり、aal1 のまま開き直した) */
  secondStep?: boolean
  /** app_users の本人の行(既定はオーナー) */
  membership?: Membership | null
  /** 招待での登録の結果 */
  signUpResult?: AuthResult
}

/** 試験の招待コード(架空) */
export const MOCK_INVITE_CODE = 'a'.repeat(64)

/** 試験の認証アプリで通る6桁 */
export const MOCK_TOTP = '246810'

export function mockBackend({
  signedIn = false,
  loadItems = () => Promise.resolve([]),
  loadFeed = () => Promise.resolve([]),
  verifyResult = { ok: true },
  email = 'owner@example.com',
  accountSaved = [],
  savesFail = false,
  passwordResult = { ok: true },
  factors = [],
  secondStep = false,
  membership = { isOwner: true, mfaRequired: false },
  signUpResult = { ok: true },
}: MockOptions = {}) {
  // fail:本人の行を読むと通信の失敗になる(試験の途中で切り替える)
  const member = { value: membership, fail: false }
  // 招待と利用者(オーナーの画面の試験用)
  const roster = { invites: [] as InviteRow[], members: [{ userId: 'owner', account: null, isOwner: true, joinedAt: '2026-11-19T00:00:00Z' }] as MemberRow[], next: 1 }
  const invites = {
    create: vi.fn<InvitesApi['create']>((note) => {
      const id = `invite-${roster.next++}`
      roster.invites.unshift({ id, note, createdAt: '2026-12-13T00:00:00Z', expiresAt: '2026-12-16T00:00:00Z', status: 'unused', account: null })
      return Promise.resolve(MOCK_INVITE_CODE)
    }),
    list: vi.fn<InvitesApi['list']>(() => Promise.resolve(roster.invites.map((row) => ({ ...row })))),
    revoke: vi.fn<InvitesApi['revoke']>((id) => {
      const row = roster.invites.find((other) => other.id === id && other.status === 'unused')
      if (row !== undefined) row.status = 'revoked'
      return Promise.resolve(row !== undefined)
    }),
    members: vi.fn<InvitesApi['members']>(() => Promise.resolve(roster.members.map((row) => ({ ...row })))),
    remove: vi.fn<InvitesApi['remove']>((userId) => {
      const before = roster.members.length
      roster.members = roster.members.filter((row) => row.isOwner || row.userId !== userId)
      return Promise.resolve(roster.members.length !== before)
    }),
  }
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
  // ログインの状態(SessionStatus)。認証アプリが verified なら、1段目のあとは2段目待ち
  const totp = { factors: factors.map((factor) => ({ ...factor })), pending: null as string | null }
  let current: SessionStatus = secondStep ? 'needs-second-step' : signedIn ? 'signed-in' : 'signed-out'
  let listener: ((status: SessionStatus, email: string | null, displayName: string | null) => void) | undefined
  let displayName: string | null = null
  function set(value: SessionStatus) {
    current = value
    listener?.(value, value === 'signed-out' ? null : email, value === 'signed-out' ? null : displayName)
  }
  function firstStepDone() {
    set(totp.factors.some((factor) => factor.verified) ? 'needs-second-step' : 'signed-in')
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
      watchSession: vi.fn((onChange: (status: SessionStatus, email: string | null, displayName: string | null) => void) => {
        listener = onChange
        onChange(current, current === 'signed-out' ? null : email, current === 'signed-out' ? null : displayName)
        return () => {
          listener = undefined
        }
      }),
      sendCode: vi.fn<AuthApi['sendCode']>(() => Promise.resolve({ ok: true })),
      verifyCode: vi.fn<AuthApi['verifyCode']>(() => {
        if (verifyResult.ok) firstStepDone()
        return Promise.resolve(verifyResult)
      }),
      signInWithPassword: vi.fn<AuthApi['signInWithPassword']>(() => {
        if (passwordResult.ok) firstStepDone()
        return Promise.resolve(passwordResult)
      }),
      needsSecondStep: vi.fn<AuthApi['needsSecondStep']>(() => Promise.resolve(current === 'needs-second-step')),
      verifyTotp: vi.fn<AuthApi['verifyTotp']>((code) => {
        if (code !== MOCK_TOTP) return Promise.resolve({ ok: false, reason: 'invalid-code', code: 'mfa_verification_failed' })
        set('signed-in')
        return Promise.resolve({ ok: true })
      }),
      listTotp: vi.fn<AuthApi['listTotp']>(() => Promise.resolve(totp.factors.map((factor) => ({ ...factor })))),
      enrollTotp: vi.fn<AuthApi['enrollTotp']>((name) => {
        totp.factors = totp.factors.filter((factor) => factor.verified)
        const id = `factor-${totp.factors.length + 1}`
        totp.factors.push({ id, name, verified: false })
        return Promise.resolve({ id, secret: 'JBSWY3DPEHPK3PXP', uri: `otpauth://totp/NODAL:${encodeURIComponent(email)}?secret=JBSWY3DPEHPK3PXP`, qr: { size: 12, path: 'M3 3h3v3h-3z' } })
      }),
      confirmTotp: vi.fn<AuthApi['confirmTotp']>((id, code) => {
        const factor = totp.factors.find((other) => other.id === id)
        if (factor === undefined || code !== MOCK_TOTP) return Promise.resolve({ ok: false, reason: 'invalid-code', code: 'mfa_verification_failed' })
        factor.verified = true
        set('signed-in')
        return Promise.resolve({ ok: true })
      }),
      removeTotp: vi.fn<AuthApi['removeTotp']>((id) => {
        totp.factors = totp.factors.filter((factor) => factor.id !== id)
        return Promise.resolve({ ok: true })
      }),
      setPassword: vi.fn<AuthApi['setPassword']>(() => Promise.resolve({ ok: true })),
      // Supabase と同じく、変えたら USER_UPDATED の知らせ(watchSession)で新しい値が届く
      setDisplayName: vi.fn<AuthApi['setDisplayName']>((name) => {
        displayName = normalizeDisplayName(name)
        set(current)
        return Promise.resolve({ ok: true })
      }),
      signOut: vi.fn((): Promise<void> => {
        set('signed-out')
        return Promise.resolve()
      }),
      // 通れば、招待で入った人としてログイン済み(aal1、認証アプリは未登録)
      signUpWithInvite: vi.fn<AuthApi['signUpWithInvite']>((account) => {
        if (signUpResult.ok) {
          member.value = { isOwner: false, mfaRequired: true }
          displayName = account
          set('signed-in')
        }
        return Promise.resolve(signUpResult)
      }),
      membership: vi.fn<AuthApi['membership']>(() =>
        member.fail ? Promise.reject(new Error('network')) : Promise.resolve(member.value === null ? null : { ...member.value }),
      ),
    },
    saves,
    opens,
    invites,
    loadItems: vi.fn(loadItems),
    loadFeed: vi.fn(loadFeed),
  } satisfies Backend
  return Object.assign(backend, { account, totp, member, roster })
}
