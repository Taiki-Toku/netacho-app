// Supabase のクライアントを作る所(アプリの中でここ1か所だけ)。画面は Backend の関数だけを使い、クライアントには触れない。
// 使う鍵は publishable キー(ブラウザーに配ってよい鍵)だけ。読める行は Supabase 側の RLS が決める(items・feed_entries は許可ユーザーだけ)。
import { createClient } from '@supabase/supabase-js'
import { classifyAuthError, FEED_DAYS, FeedLoadError, IMPORT_CHUNK, safeErrorCode, supabaseConfigFrom, type AuthResult, type Backend, type InviteRow, type InviteStatus, type MemberRow, type SupabaseConfig, type TotpEnrollment } from './backend.ts'
import { ACCOUNT_NAME_PATTERN, INVITE_CODE_PATTERN, INVITE_EMAIL_DOMAIN } from '../lib/loginId.ts'
import { displayNameOf, normalizeDisplayName } from './displayName.ts'
import { aalOf, sessionStatus, statusFromServer } from './sessionStatus.ts'
import { qrPathOf } from '../lib/qrSvg.ts'
import { FEED_COLUMNS, rowsToFeed } from './feedRow.ts'
import { ITEM_COLUMNS, rowsToItems } from './itemRow.ts'

const MAX_ITEMS = 1000
const MAX_FEED = 1000
/** 保存を読む件数の上限(毎日数件の見込みで、数年分) */
const MAX_SAVES = 5000
/** 同じ行がすでにある(保存済み)。保存の追加では失敗にしない */
const UNIQUE_VIOLATION = '23505'

/** 保存の読み書きの失敗。サーバーの文言は持たず、検査を通った code だけを持つ */
function savesError(code: unknown): Error {
  const safe = safeErrorCode(code)
  return new Error(safe === undefined ? '保存を読み書きできませんでした' : `保存を読み書きできませんでした(${safe})`)
}
const DAY_MS = 24 * 60 * 60 * 1000

/** 認証アプリの操作の失敗。サーバーの文言は持たず、検査を通った code だけを持つ */
function totpError(code: unknown): Error {
  const safe = safeErrorCode(code)
  return new Error(safe === undefined ? '認証アプリの設定を読み書きできませんでした' : `認証アプリの設定を読み書きできませんでした(${safe})`)
}

/** 追加の応答を画面に渡す形にする。uri は otpauth://totp/ で始まるときだけ(リンクにするため。詳細設計 9.3) */
export function enrollmentOf(id: string, secret: string, uri: string, qrCode?: string): TotpEnrollment {
  return { id, secret, uri: uri.startsWith('otpauth://totp/') ? uri : null, qr: qrPathOf(qrCode) }
}

/** 招待・利用者の管理の失敗。サーバーの文言は持たず、検査を通った code だけを持つ */
function invitesError(code: unknown): Error {
  const safe = safeErrorCode(code)
  return new Error(safe === undefined ? '招待を読み書きできませんでした' : `招待を読み書きできませんでした(${safe})`)
}

function record(row: unknown): Record<string, unknown> {
  return typeof row === 'object' && row !== null ? (row as Record<string, unknown>) : {}
}

const INVITE_STATUSES: readonly InviteStatus[] = ['unused', 'used', 'expired', 'revoked']

/** list_invites の行を画面の形にする。形が違う行は捨てる(外から来たデータとして扱う) */
export function rowsToInvites(rows: unknown): InviteRow[] {
  if (!Array.isArray(rows)) return []
  return rows.flatMap((row: unknown) => {
    const r = record(row)
    const status = INVITE_STATUSES.find((value) => value === r.status)
    if (typeof r.id !== 'string' || typeof r.created_at !== 'string' || typeof r.expires_at !== 'string' || status === undefined) return []
    const account = typeof r.account === 'string' && ACCOUNT_NAME_PATTERN.test(r.account) ? r.account : null
    return [{ id: r.id, note: typeof r.note === 'string' ? r.note : '', createdAt: r.created_at, expiresAt: r.expires_at, status, account }]
  })
}

/** list_members の行を画面の形にする。形が違う行は捨てる */
export function rowsToMembers(rows: unknown): MemberRow[] {
  if (!Array.isArray(rows)) return []
  return rows.flatMap((row: unknown) => {
    const r = record(row)
    if (typeof r.user_id !== 'string' || typeof r.joined_at !== 'string' || typeof r.is_owner !== 'boolean') return []
    const account = typeof r.account === 'string' && ACCOUNT_NAME_PATTERN.test(r.account) ? r.account : null
    return [{ userId: r.user_id, account, isOwner: r.is_owner, joinedAt: r.joined_at }]
  })
}

/** 環境変数が2つともあれば Supabase の Backend を作り、無ければ undefined(今までどおり local-data → fixtures)。作り方は試験で差し替える */
export function backendFromEnv(
  env: Parameters<typeof supabaseConfigFrom>[0],
  create: (config: SupabaseConfig) => Backend = createSupabaseBackend,
): Backend | undefined {
  const config = supabaseConfigFrom(env)
  return config === null ? undefined : create(config)
}

/** now は今の時刻(公式フィードの 90 日の起点)。試験で差し替える */
export function createSupabaseBackend(config: SupabaseConfig, now: () => Date = () => new Date()): Backend {
  // セッションは supabase-js の既定のまま(端末の localStorage に保存し、期限の前に自動で更新する)。
  // detectSessionInUrl だけ切る:ログインはメールのコードで行い、URL からトークンを受け取る経路を使わないため
  const client = createClient(config.url, config.publishableKey, {
    auth: { detectSessionInUrl: false },
  })

  async function call(run: () => Promise<{ error: unknown }>): Promise<AuthResult> {
    try {
      const { error } = await run()
      return error === null ? { ok: true } : classifyAuthError(error)
    } catch (error: unknown) {
      return classifyAuthError(error)
    }
  }

  return {
    auth: {
      watchSession(onChange) {
        // 登録すると INITIAL_SESSION で今の状態が届く。中で await しない(supabase-js の注意書きのとおり)。
        // ログインの直後の応答には user.factors が入らないことがあり、そのまま判定すると、2段目の前に「ログイン済み」と
        // 出してしまう(ニュースの無い画面が一度出る)。そこで aal2 でないセッションは、Auth から利用者を読み直してから知らせる。
        // 読み直しの間は何も知らせない(画面はログインの画面のまま)。古い読み直しの結果は捨てる。読み直せなければ2段目待ち
        let latest = 0
        const { data } = client.auth.onAuthStateChange((_event, session) => {
          const seq = ++latest
          const quick = sessionStatus(session)
          if (session === null || quick !== 'signed-in' || aalOf(session.access_token) === 'aal2') {
            onChange(
              quick,
              quick === 'signed-out' ? null : (session?.user.email ?? null),
              quick === 'signed-out' ? null : displayNameOf(session?.user.user_metadata),
            )
            return
          }
          setTimeout(() => {
            void statusFromServer(session, () => client.auth.getUser(session.access_token)).then((status) => {
              if (seq === latest) onChange(status, session.user.email ?? null, displayNameOf(session.user.user_metadata))
            })
          }, 0)
        })
        return () => {
          latest = -1
          data.subscription.unsubscribe()
        }
      },
      sendCode: (email) => call(() => client.auth.signInWithOtp({ email, options: { shouldCreateUser: false } })),
      verifyCode: (email, token) => call(() => client.auth.verifyOtp({ email, token, type: 'email' })),
      signInWithPassword: (email, password) => call(() => client.auth.signInWithPassword({ email, password })),
      async needsSecondStep() {
        try {
          // 分からないとき(失敗・例外)は、安全な側(2段目待ち)に倒す。登録が無ければ6桁は通らず、「最初からやり直す」で戻れる
          // 利用者を Auth から読み直して決める(セッションの中の user.factors はログインの直後に空のことがある)
          const { data: current } = await client.auth.getSession()
          if (current.session === null) return true
          const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel(current.session.access_token)
          if (error !== null) return true
          return data.currentLevel !== data.nextLevel
        } catch {
          return true
        }
      },
      async verifyTotp(code) {
        // 登録済みの認証アプリ(verified の TOTP)を順に試す。要素ごとに秘密が違うので、合う1つで通る
        let factors: { id: string }[]
        try {
          const { data, error } = await client.auth.mfa.listFactors()
          if (error !== null) return classifyAuthError(error)
          factors = data.totp
        } catch (error: unknown) {
          return classifyAuthError(error)
        }
        let last: AuthResult = { ok: false, reason: 'invalid-code' }
        for (const factor of factors) {
          last = await call(() => client.auth.mfa.challengeAndVerify({ factorId: factor.id, code }))
          if (last.ok || last.reason !== 'invalid-code') return last
        }
        return last
      },
      async listTotp() {
        const { data, error } = await client.auth.mfa.listFactors()
        if (error !== null) throw totpError(error.code)
        return data.all
          .filter((factor) => factor.factor_type === 'totp')
          .map((factor) => ({ id: factor.id, name: factor.friendly_name ?? '', verified: factor.status === 'verified' }))
      },
      async enrollTotp(name) {
        // 前に途中で止めた要素(unverified)を外してから足す(名前の重なりで断られないように)
        const listed = await client.auth.mfa.listFactors()
        if (listed.error !== null) throw totpError(listed.error.code)
        for (const factor of listed.data.all) {
          if (factor.factor_type === 'totp' && factor.status === 'unverified') {
            const removed = await client.auth.mfa.unenroll({ factorId: factor.id })
            if (removed.error !== null) throw totpError(removed.error.code)
          }
        }
        const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: name })
        if (error !== null) throw totpError(error.code)
        return enrollmentOf(data.id, data.totp.secret, data.totp.uri, data.totp.qr_code)
      },
      confirmTotp: (id, code) => call(() => client.auth.mfa.challengeAndVerify({ factorId: id, code })),
      removeTotp: (id) => call(() => client.auth.mfa.unenroll({ factorId: id })),
      setPassword: (password, currentPassword) => call(() => client.auth.updateUser({ password, current_password: currentPassword })),
      // user_metadata の display_name だけを変える(ほかの鍵はそのまま残る)。形は normalizeDisplayName でそろえてから送る
      setDisplayName: (name) => call(() => client.auth.updateUser({ data: { display_name: normalizeDisplayName(name) } })),
      // メールアドレスは内部の形(アカウント名@nodal.invalid)。コードは user_metadata で渡し、DB の登録の関門が確かめて消す
      signUpWithInvite: (account, password, code) =>
        call(() =>
          client.auth.signUp({
            email: `${account}@${INVITE_EMAIL_DOMAIN}`,
            password,
            options: { data: { invite_code: code, display_name: account } },
          }),
        ),
      async membership() {
        // 本人の行だけが RLS で見える(app_users_read_self。aal1 でも読める)
        const { data: current } = await client.auth.getSession()
        const userId = current.session?.user.id
        if (userId === undefined) return null
        const { data, error } = await client.from('app_users').select('is_owner, mfa_required').eq('user_id', userId).limit(1)
        // 42703(列が無い):本番に 0009 を流す前。今までどおり行なしとして扱い、画面は出す(画面を先に配っても止めない)
        if (error?.code === '42703') return null
        if (error !== null) throw invitesError(error.code)
        const row = Array.isArray(data) ? record(data[0]) : {}
        if (typeof row.is_owner !== 'boolean' || typeof row.mfa_required !== 'boolean') return null
        return { isOwner: row.is_owner, mfaRequired: row.mfa_required }
      },
      async signOut() {
        // 既定(global)はサーバーの側でもセッションを無効にする。ただし通信に失敗すると、例外を投げずに error を返し、
        // 端末のセッションを消さない。そのときは端末だけのログアウト(local)で、端末のセッションを確実に消す
        try {
          const { error } = await client.auth.signOut()
          if (error === null) return
        } catch {
          // 下で端末のセッションを消す
        }
        try {
          await client.auth.signOut({ scope: 'local' })
        } catch {
          // local は通信しないので、ここには来ない想定
        }
      },
    },
    invites: {
      async create(note) {
        const response = await client.rpc('create_invite', { note })
        if (response.error !== null) throw invitesError(response.error.code)
        const data: unknown = response.data
        const code = data
        if (typeof code !== 'string' || !INVITE_CODE_PATTERN.test(code)) throw invitesError(undefined)
        return code
      },
      async list() {
        const response = await client.rpc('list_invites')
        if (response.error !== null) throw invitesError(response.error.code)
        const data: unknown = response.data
        return rowsToInvites(data)
      },
      async revoke(id) {
        const response = await client.rpc('revoke_invite', { invite_id: id })
        if (response.error !== null) throw invitesError(response.error.code)
        const data: unknown = response.data
        return data === true
      },
      async members() {
        const response = await client.rpc('list_members')
        if (response.error !== null) throw invitesError(response.error.code)
        const data: unknown = response.data
        return rowsToMembers(data)
      },
      async remove(userId) {
        const response = await client.rpc('remove_member', { member_id: userId })
        if (response.error !== null) throw invitesError(response.error.code)
        const data: unknown = response.data
        return data === true
      },
    },
    saves: {
      async list() {
        const { data, error } = await client.from('user_saves').select('item_id').order('saved_at', { ascending: true }).limit(MAX_SAVES)
        if (error !== null) throw savesError(error.code)
        // 形が違う行は捨てる(外から来たデータとして扱う)
        return (data as unknown[]).flatMap((row) => {
          const id = typeof row === 'object' && row !== null ? (row as Record<string, unknown>).item_id : undefined
          return typeof id === 'string' ? [id] : []
        })
      },
      async add(id) {
        // owner_id は送らない(DB の既定でログイン中の本人になり、RLS が本人以外を拒む)
        const { error } = await client.from('user_saves').insert({ item_id: id })
        if (error !== null && error.code !== UNIQUE_VIOLATION) throw savesError(error.code)
      },
      async remove(id) {
        const { error } = await client.from('user_saves').delete().eq('item_id', id)
        if (error !== null) throw savesError(error.code)
      },
      async removeAll() {
        // 条件なしの delete は PostgREST が受けないことがあるため、すべての行に当たる条件を付ける。消えるのは RLS で本人の行だけ
        const { error } = await client.from('user_saves').delete().neq('item_id', '')
        if (error !== null) throw savesError(error.code)
      },
      async importIds(ids) {
        if (ids.length > IMPORT_CHUNK) throw new Error('importIds:件数が多すぎます')
        const response = await client.rpc('import_saves', { ids: [...ids] })
        if (response.error !== null) throw savesError(response.error.code)
        // 関数の型を生成していないので、返り値は形を確かめてから使う
        const count: unknown = response.data
        return typeof count === 'number' ? count : 0
      },
    },
    opens: {
      async record(id) {
        // 送るのは item_id だけ(owner_id と日付は DB の既定。列の権限で、ほかの列は入れられない)
        const { error } = await client.from('item_opens').insert({ item_id: id })
        if (error !== null && error.code !== UNIQUE_VIOLATION) throw savesError(error.code)
      },
      async removeAll() {
        const { error } = await client.from('item_opens').delete().neq('item_id', '')
        if (error !== null) throw savesError(error.code)
      },
    },
    async loadItems() {
      const { data, error } = await client
        .from('items')
        .select(ITEM_COLUMNS)
        .order('date', { ascending: false })
        .order('sort_order', { ascending: true })
        .limit(MAX_ITEMS)
      if (error !== null) {
        // 画面に出すのは code だけ(サーバーの文言は出さない)
        const code = safeErrorCode(error.code)
        throw new Error(code === undefined ? 'ニュースを読み込めませんでした' : `ニュースを読み込めませんでした(${code})`)
      }
      return rowsToItems(data)
    },
    async loadFeed() {
      // 90 日前の時刻は、呼ぶたびに今の時刻から作る(開いたままの日をまたいでも古くならない)
      const since = new Date(now().getTime() - FEED_DAYS * DAY_MS).toISOString()
      const { data, error } = await client
        .from('feed_entries')
        .select(FEED_COLUMNS)
        .gte('sort_at', since)
        .order('sort_at', { ascending: false })
        .limit(MAX_FEED)
      // 画面に出すのは code だけ(サーバーの文言は出さない)
      if (error !== null) throw new FeedLoadError(safeErrorCode(error.code))
      return rowsToFeed(data)
    },
  }
}
