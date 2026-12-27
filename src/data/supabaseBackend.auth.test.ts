// supabaseBackend の認証・招待の部分の試験。supabase-js の createClient を偽物に差し替え、通信はしない。
// 画面の試験(App.*.test.tsx)は mockBackend を使うので、ここで Supabase とのつなぎの所を直接確かめる。
// 方針:分からないとき(失敗・例外・古い応答)は安全な側(2段目待ち・失敗)に倒れること、サーバーの文言を画面に持ち込まないこと
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Session = { access_token: string; user: { id: string; email?: string; user_metadata?: unknown; factors?: { status: string }[] } } | null
type Listener = (event: string, session: Session) => void

let listener: Listener | null = null
const unsubscribe = vi.fn()
const auth = {
  onAuthStateChange: vi.fn((callback: Listener) => {
    listener = callback
    return { data: { subscription: { unsubscribe } } }
  }),
  getUser: vi.fn(),
  getSession: vi.fn(),
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  mfa: {
    getAuthenticatorAssuranceLevel: vi.fn(),
    listFactors: vi.fn(),
    challengeAndVerify: vi.fn(),
    enroll: vi.fn(),
    unenroll: vi.fn(),
  },
}
const rpc = vi.fn()
let itemsResult: { data: unknown; error: unknown } = { data: [], error: null }
function itemsBuilder() {
  const builder = {
    select: () => builder,
    order: () => builder,
    limit: () => builder,
    then: (resolve: (value: typeof itemsResult) => unknown) => Promise.resolve(itemsResult).then(resolve),
  }
  return builder
}

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth, rpc, from: () => itemsBuilder() }),
}))

const { createSupabaseBackend } = await import('./supabaseBackend.ts')
const config = { url: 'https://example.supabase.co', publishableKey: 'k' }

/** aal だけを持つ架空の JWT(署名は確かめないので、3つ目は飾り) */
function jwt(aal: string): string {
  const payload = btoa(JSON.stringify({ aal })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
  return `x.${payload}.sig`
}
function session(aal: string, factors?: { status: string }[]): NonNullable<Session> {
  return { access_token: jwt(aal), user: { id: 'u1', email: 'max@nodal.invalid', user_metadata: { display_name: 'max' }, factors } }
}

beforeEach(() => {
  vi.clearAllMocks()
  listener = null
  itemsResult = { data: [], error: null }
})

afterEach(() => {
  vi.useRealTimers()
})

describe('ログインの状態の知らせ(watchSession。詳細設計 9.3)', () => {
  function watch() {
    const onChange = vi.fn()
    const stop = createSupabaseBackend(config).auth.watchSession(onChange)
    if (listener === null) throw new Error('onAuthStateChange が呼ばれていません')
    return { onChange, stop, emit: listener }
  }

  it('セッションが無ければすぐに signed-out を知らせ、メールと表示名は渡さない', () => {
    const { onChange, emit } = watch()
    emit('INITIAL_SESSION', null)
    expect(onChange).toHaveBeenCalledWith('signed-out', null, null)
    expect(auth.getUser).not.toHaveBeenCalled()
  })

  it('aal2 のセッションは読み直さずに signed-in を知らせる', () => {
    const { onChange, emit } = watch()
    emit('SIGNED_IN', session('aal2', [{ status: 'verified' }]))
    expect(onChange).toHaveBeenCalledWith('signed-in', 'max@nodal.invalid', 'max')
    expect(auth.getUser).not.toHaveBeenCalled()
  })

  it('aal1 で要素が見えるセッションは、読み直さずに2段目待ちを知らせる', () => {
    const { onChange, emit } = watch()
    emit('SIGNED_IN', session('aal1', [{ status: 'verified' }]))
    expect(onChange).toHaveBeenCalledWith('needs-second-step', 'max@nodal.invalid', 'max')
    expect(auth.getUser).not.toHaveBeenCalled()
  })

  it('TST-AUTH2-05 aal1 で要素が空のセッションは、Auth から読み直すまで何も知らせず、verified の要素があれば2段目待ち', async () => {
    vi.useFakeTimers()
    auth.getUser.mockResolvedValue({ data: { user: { id: 'u1', factors: [{ status: 'verified' }] } }, error: null })
    const { onChange, emit } = watch()
    emit('SIGNED_IN', session('aal1', []))
    expect(onChange).not.toHaveBeenCalled()
    await vi.runAllTimersAsync()
    expect(auth.getUser).toHaveBeenCalledWith(jwt('aal1'))
    expect(onChange).toHaveBeenCalledExactlyOnceWith('needs-second-step', 'max@nodal.invalid', 'max')
  })

  it('読み直しに失敗・例外・利用者なしのときは2段目待ちに倒す(ログイン済みにしない)', async () => {
    vi.useFakeTimers()
    const answers = [
      () => Promise.resolve({ data: { user: null }, error: { code: 'bad_jwt' } }),
      () => Promise.reject(new TypeError('Failed to fetch')),
      () => Promise.resolve({ data: { user: null }, error: null }),
    ]
    for (const answer of answers) {
      auth.getUser.mockImplementationOnce(answer)
      const { onChange, emit } = watch()
      emit('SIGNED_IN', session('aal1', []))
      await vi.runAllTimersAsync()
      expect(onChange).toHaveBeenCalledExactlyOnceWith('needs-second-step', 'max@nodal.invalid', 'max')
    }
  })

  it('要素の無い利用者は、読み直しの後に signed-in', async () => {
    vi.useFakeTimers()
    auth.getUser.mockResolvedValue({ data: { user: { id: 'u1', factors: [] } }, error: null })
    const { onChange, emit } = watch()
    emit('SIGNED_IN', session('aal1'))
    await vi.runAllTimersAsync()
    expect(onChange).toHaveBeenCalledExactlyOnceWith('signed-in', 'max@nodal.invalid', 'max')
  })

  it('読み直しの途中で次の知らせが来たら、古い読み直しの結果は捨てる', async () => {
    vi.useFakeTimers()
    let finish: (value: unknown) => void = () => undefined
    auth.getUser.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const { onChange, emit } = watch()
    emit('SIGNED_IN', session('aal1', []))
    await vi.runAllTimersAsync()
    emit('SIGNED_OUT', null)
    finish({ data: { user: { id: 'u1', factors: [] } }, error: null })
    await vi.runAllTimersAsync()
    expect(onChange.mock.calls).toEqual([['signed-out', null, null]])
  })

  it('止めた後は、読み直しの結果を知らせず、購読も外す', async () => {
    vi.useFakeTimers()
    auth.getUser.mockResolvedValue({ data: { user: { id: 'u1', factors: [] } }, error: null })
    const { onChange, emit, stop } = watch()
    emit('SIGNED_IN', session('aal1', []))
    stop()
    await vi.runAllTimersAsync()
    expect(onChange).not.toHaveBeenCalled()
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
})

describe('2段目が要るか(needsSecondStep)', () => {
  const needs = () => createSupabaseBackend(config).auth.needsSecondStep()

  it('aal1 → aal2 が要るなら true、そろっていれば false', async () => {
    auth.getSession.mockResolvedValue({ data: { session: session('aal1') } })
    auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValueOnce({ data: { currentLevel: 'aal1', nextLevel: 'aal2' }, error: null })
    await expect(needs()).resolves.toBe(true)
    auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValueOnce({ data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null })
    await expect(needs()).resolves.toBe(false)
    expect(auth.mfa.getAuthenticatorAssuranceLevel).toHaveBeenLastCalledWith(jwt('aal1'))
  })

  it('セッションなし・エラー・例外のときは安全な側(true)に倒す', async () => {
    auth.getSession.mockResolvedValueOnce({ data: { session: null } })
    await expect(needs()).resolves.toBe(true)

    auth.getSession.mockResolvedValue({ data: { session: session('aal1') } })
    auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValueOnce({ data: null, error: { code: 'unexpected_failure' } })
    await expect(needs()).resolves.toBe(true)
    auth.mfa.getAuthenticatorAssuranceLevel.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(needs()).resolves.toBe(true)
    auth.getSession.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(needs()).resolves.toBe(true)
  })
})

describe('6桁の確認(verifyTotp)', () => {
  const verify = (code: string) => createSupabaseBackend(config).auth.verifyTotp(code)
  const invalid = { error: { code: 'mfa_verification_failed' } }

  it('TST-AUTH2-05 登録済みの要素を順に試し、合った1つで通る(残りは試さない)', async () => {
    auth.mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }] }, error: null })
    auth.mfa.challengeAndVerify.mockResolvedValueOnce(invalid).mockResolvedValueOnce({ error: null })
    await expect(verify('123456')).resolves.toEqual({ ok: true })
    expect(auth.mfa.challengeAndVerify.mock.calls).toEqual([[{ factorId: 'f1', code: '123456' }], [{ factorId: 'f2', code: '123456' }]])
  })

  it('どれにも合わなければ invalid-code。要素が無くても invalid-code(通さない)', async () => {
    auth.mfa.listFactors.mockResolvedValueOnce({ data: { totp: [{ id: 'f1' }, { id: 'f2' }] }, error: null })
    auth.mfa.challengeAndVerify.mockResolvedValue(invalid)
    await expect(verify('000000')).resolves.toMatchObject({ ok: false, reason: 'invalid-code' })
    expect(auth.mfa.challengeAndVerify).toHaveBeenCalledTimes(2)

    auth.mfa.listFactors.mockResolvedValueOnce({ data: { totp: [] }, error: null })
    await expect(verify('000000')).resolves.toEqual({ ok: false, reason: 'invalid-code' })
  })

  it('コード違い以外の失敗(回数の上限など)は、そこで止めて次の要素を試さない', async () => {
    auth.mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'f1' }, { id: 'f2' }] }, error: null })
    auth.mfa.challengeAndVerify.mockResolvedValueOnce({ error: { code: 'over_request_rate_limit', status: 429 } })
    await expect(verify('123456')).resolves.toMatchObject({ ok: false, reason: 'rate-limit' })
    expect(auth.mfa.challengeAndVerify).toHaveBeenCalledOnce()
  })

  it('要素の一覧を読めない・例外のときは失敗を返す(例外を投げない)', async () => {
    auth.mfa.listFactors.mockResolvedValueOnce({ data: null, error: { code: 'session_not_found' } })
    await expect(verify('123456')).resolves.toMatchObject({ ok: false, reason: 'session-expired' })
    auth.mfa.listFactors.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(verify('123456')).resolves.toMatchObject({ ok: false })
    expect(auth.mfa.challengeAndVerify).not.toHaveBeenCalled()
  })
})

describe('認証アプリの一覧と登録(詳細設計 9.3)', () => {
  const totp = createSupabaseBackend(config).auth

  it('一覧は totp の要素だけを、名前と verified の有無にして返す', async () => {
    auth.mfa.listFactors.mockResolvedValue({
      data: { all: [
        { id: 'f1', factor_type: 'totp', friendly_name: 'iPhone', status: 'verified' },
        { id: 'f2', factor_type: 'totp', friendly_name: null, status: 'unverified' },
        { id: 'p1', factor_type: 'phone', friendly_name: 'phone', status: 'verified' },
      ] },
      error: null,
    })
    await expect(totp.listTotp()).resolves.toEqual([
      { id: 'f1', name: 'iPhone', verified: true },
      { id: 'f2', name: '', verified: false },
    ])
  })

  it('一覧の失敗は code だけを添えた決まった文にする(サーバーの文言は持たない)', async () => {
    auth.mfa.listFactors.mockResolvedValue({ data: null, error: { code: 'unexpected_failure', message: 'サーバーの詳しい文言' } })
    await expect(totp.listTotp()).rejects.toThrow('認証アプリの設定を読み書きできませんでした(unexpected_failure)')
    auth.mfa.listFactors.mockResolvedValue({ data: null, error: { code: '<b>x</b>' } })
    await expect(totp.listTotp()).rejects.toThrow(/^認証アプリの設定を読み書きできませんでした$/)
  })

  it('登録の前に、途中で止めた totp の要素(unverified)だけを外す。verified と totp 以外は外さない', async () => {
    auth.mfa.listFactors.mockResolvedValue({
      data: { all: [
        { id: 'old', factor_type: 'totp', status: 'unverified' },
        { id: 'kept', factor_type: 'totp', status: 'verified' },
        { id: 'p1', factor_type: 'phone', status: 'unverified' },
      ] },
      error: null,
    })
    auth.mfa.unenroll.mockResolvedValue({ error: null })
    auth.mfa.enroll.mockResolvedValue({ data: { id: 'new', totp: { secret: 'S', uri: 'otpauth://totp/NODAL:max?secret=S', qr_code: '' } }, error: null })
    const enrolled = await totp.enrollTotp('iPhone')
    expect(auth.mfa.unenroll.mock.calls).toEqual([[{ factorId: 'old' }]])
    expect(auth.mfa.enroll).toHaveBeenCalledWith({ factorType: 'totp', friendlyName: 'iPhone' })
    expect(enrolled).toMatchObject({ id: 'new', secret: 'S', uri: 'otpauth://totp/NODAL:max?secret=S' })
  })

  it('外すのに失敗したら登録へ進まない。登録の失敗も code だけを添える', async () => {
    auth.mfa.listFactors.mockResolvedValue({ data: { all: [{ id: 'old', factor_type: 'totp', status: 'unverified' }] }, error: null })
    auth.mfa.unenroll.mockResolvedValueOnce({ error: { code: 'insufficient_aal' } })
    await expect(totp.enrollTotp('iPhone')).rejects.toThrow('(insufficient_aal)')
    expect(auth.mfa.enroll).not.toHaveBeenCalled()

    auth.mfa.unenroll.mockResolvedValue({ error: null })
    auth.mfa.enroll.mockResolvedValueOnce({ data: null, error: { code: 'mfa_factor_name_conflict', message: 'サーバーの詳しい文言' } })
    await expect(totp.enrollTotp('iPhone')).rejects.toThrow('認証アプリの設定を読み書きできませんでした(mfa_factor_name_conflict)')
  })

  it('TST-AUTH2-07 登録の応答の URI が otpauth://totp/ でなければリンクにしない', async () => {
    auth.mfa.listFactors.mockResolvedValue({ data: { all: [] }, error: null })
    auth.mfa.enroll.mockResolvedValue({ data: { id: 'new', totp: { secret: 'S', uri: 'javascript:alert(1)', qr_code: '' } }, error: null })
    await expect(totp.enrollTotp('iPhone')).resolves.toMatchObject({ uri: null })
  })
})

describe('ログインと登録で送る中身', () => {
  const a = createSupabaseBackend(config).auth

  it('メールのコードは、登録されていない人を作らない(shouldCreateUser: false)', async () => {
    auth.signInWithOtp.mockResolvedValue({ error: null })
    await expect(a.sendCode('max@example.com')).resolves.toEqual({ ok: true })
    expect(auth.signInWithOtp).toHaveBeenCalledWith({ email: 'max@example.com', options: { shouldCreateUser: false } })
  })

  it('TST-INV-09 招待の登録は アカウント名@nodal.invalid と、metadata に招待コードと表示名だけを送る', async () => {
    auth.signUp.mockResolvedValue({ error: null })
    const code = 'a'.repeat(64)
    await expect(a.signUpWithInvite('new_user', 'pass-word-x', code)).resolves.toEqual({ ok: true })
    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'new_user@nodal.invalid',
      password: 'pass-word-x',
      options: { data: { invite_code: code, display_name: 'new_user' } },
    })
  })

  it('登録が 500 で断られても、通信の失敗とは分ける(使えない招待の知らせを出すため)', async () => {
    auth.signUp.mockResolvedValue({ error: { name: 'AuthRetryableFetchError', status: 500 } })
    await expect(a.signUpWithInvite('new_user', 'pass-word-x', 'a'.repeat(64))).resolves.toMatchObject({ ok: false, reason: 'unknown' })
  })

  it('TST-AUTH2-08 パスワードの再設定は現在のパスワードも送り、表示名は display_name だけを送る', async () => {
    auth.updateUser.mockResolvedValue({ error: null })
    await a.setPassword('new-password', 'old-password')
    expect(auth.updateUser).toHaveBeenLastCalledWith({ password: 'new-password', current_password: 'old-password' })
    await a.setDisplayName('  max  ')
    const last = auth.updateUser.mock.lastCall?.[0] as { data: Record<string, unknown> }
    expect(Object.keys(last)).toEqual(['data'])
    expect(Object.keys(last.data)).toEqual(['display_name'])
  })

  it('例外を投げる呼び出しも、失敗の結果に変える(画面に例外を上げない)', async () => {
    auth.signInWithPassword.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(a.signInWithPassword('max@nodal.invalid', 'x')).resolves.toMatchObject({ ok: false })
  })
})

describe('招待と利用者の管理(rpc。詳細設計 13 章)', () => {
  const invites = createSupabaseBackend(config).invites

  it('TST-INV-11 作った招待のコードは 64 桁の 16 進だけを受け取る。形が違えば失敗にする', async () => {
    rpc.mockResolvedValueOnce({ data: 'b'.repeat(64), error: null })
    await expect(invites.create('架空のメモ')).resolves.toBe('b'.repeat(64))
    expect(rpc).toHaveBeenLastCalledWith('create_invite', { note: '架空のメモ' })
    for (const data of ['B'.repeat(64), 'b'.repeat(63), 'https://example.com/', 1, null]) {
      rpc.mockResolvedValueOnce({ data, error: null })
      await expect(invites.create('')).rejects.toThrow(/^招待を読み書きできませんでした$/)
    }
  })

  it('rpc の失敗は code だけを添えた決まった文にする', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'サーバーの詳しい文言' } })
    for (const call of [() => invites.create(''), () => invites.list(), () => invites.revoke('i'), () => invites.members(), () => invites.remove('u')]) {
      await expect(call()).rejects.toThrow('招待を読み書きできませんでした(42501)')
    }
  })

  it('取り消し・外すは、応答が true のときだけ成功にする', async () => {
    for (const [data, expected] of [[true, true], [false, false], ['true', false], [1, false], [null, false]] as const) {
      rpc.mockResolvedValueOnce({ data, error: null })
      await expect(invites.revoke('i1')).resolves.toBe(expected)
      rpc.mockResolvedValueOnce({ data, error: null })
      await expect(invites.remove('u1')).resolves.toBe(expected)
    }
    expect(rpc).toHaveBeenCalledWith('revoke_invite', { invite_id: 'i1' })
    expect(rpc).toHaveBeenCalledWith('remove_member', { member_id: 'u1' })
  })

  it('一覧は形を確かめた行だけ。アカウント名の形が違えば null にする', async () => {
    rpc.mockResolvedValueOnce({
      data: [
        { user_id: 'u1', joined_at: '2026-12-13T00:00:00Z', is_owner: true, account: 'max' },
        { user_id: 'u2', joined_at: '2026-12-13T00:00:00Z', is_owner: false, account: '<b>x</b>' },
        { user_id: 'u3', joined_at: '2026-12-13T00:00:00Z', is_owner: 'false' },
      ],
      error: null,
    })
    await expect(invites.members()).resolves.toEqual([
      { userId: 'u1', account: 'max', isOwner: true, joinedAt: '2026-12-13T00:00:00Z' },
      { userId: 'u2', account: null, isOwner: false, joinedAt: '2026-12-13T00:00:00Z' },
    ])
    rpc.mockResolvedValueOnce({ data: { not: 'array' }, error: null })
    await expect(invites.members()).resolves.toEqual([])
  })
})

describe('ニュースの読み込みの失敗', () => {
  it('code だけを添え、形の違う code とサーバーの文言は出さない', async () => {
    itemsResult = { data: null, error: { code: 'PGRST301', message: 'サーバーの詳しい文言' } }
    await expect(createSupabaseBackend(config).loadItems()).rejects.toThrow('ニュースを読み込めませんでした(PGRST301)')
    itemsResult = { data: null, error: { code: 'x y', message: 'サーバーの詳しい文言' } }
    await expect(createSupabaseBackend(config).loadItems()).rejects.toThrow(/^ニュースを読み込めませんでした$/)
  })
})
