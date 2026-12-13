// Supabase モードで画面が使う関数の形(ログインの関数と、ネタ・公式フィードの一覧を返す関数)。
// 本物は supabaseBackend.ts が作る。試験ではこの形のモックを渡す(ネットワークを使わない)。
// このファイルは supabase-js を import しない(モードの判定とエラーの分類を、通信なしで試験するため)。
import type { FeedEntry, Item } from './types.ts'
import type { QrPath } from '../lib/qrSvg.ts'

export type AuthFailure =
  | 'invalid-code'
  | 'invalid-credentials'
  | 'weak-password'
  | 'reauth-needed'
  | 'rate-limit'
  | 'not-allowed'
  | 'network'
  /** 2段目(認証アプリの6桁)を済ませたセッションでないとできない操作(認証アプリを外すなど) */
  | 'needs-aal2'
  /** 現在のパスワードが違う・無い(パスワードの変更) */
  | 'wrong-current-password'
  /** ログインが切れている・見つからない */
  | 'session-expired'
  | 'unknown'

export type AuthResult = { ok: true } | { ok: false; reason: AuthFailure; code?: string }

/**
 * セッションの状態(詳細設計 9.3)。
 * needs-second-step:パスワードかメールのコードで入ったが、登録済みの認証アプリの6桁がまだ(aal1 で、次の段が aal2)。
 * この間はデータを読まない(読んでも RLS で 0 行。0007)
 */
export type SessionStatus = 'signed-out' | 'needs-second-step' | 'signed-in'

/** 認証アプリ(TOTP)の要素。名前は利用者が付けたもの(画面に文字として出すだけ) */
export interface TotpFactor {
  id: string
  name: string
  verified: boolean
}

/** 認証アプリを追加するときに見せるもの。uri は otpauth://totp/ で始まるときだけ値がある(リンクにする) */
export interface TotpEnrollment {
  id: string
  secret: string
  uri: string | null
  /** QR コード(黒いマスの位置だけ。読めなければ null) */
  qr: QrPath | null
}

export interface AuthApi {
  /**
   * ログインの状態を見張る。登録した直後に今の状態を1回知らせ、以後は変わるたびに知らせる。戻り値で見張りをやめる。
   * email はログイン中の人のメールアドレス(設定の画面に出す)。ログアウト中は null。
   * displayName は表示名(user_metadata.display_name。displayName.ts で形をそろえた値)。未設定・ログアウト中は null
   */
  watchSession(onChange: (status: SessionStatus, email: string | null, displayName: string | null) => void): () => void
  /** メールに6桁のコードを送る(新しい利用者は作らない。非常時の予備) */
  sendCode(email: string): Promise<AuthResult>
  /** 届いたコードでログインする(1段目) */
  verifyCode(email: string, token: string): Promise<AuthResult>
  /** メールアドレスとパスワードでログインする(1段目) */
  signInWithPassword(email: string, password: string): Promise<AuthResult>
  /** 1段目のあと、認証アプリの6桁がまだ要るか(登録済みの要素があり、今のセッションが aal1)。分からなければ true(安全な側) */
  needsSecondStep(): Promise<boolean>
  /** 認証アプリの6桁で2段目を済ませる(登録済みの要素を順に試す) */
  verifyTotp(code: string): Promise<AuthResult>
  /** 認証アプリの要素の一覧。読めなければ例外を投げる */
  listTotp(): Promise<TotpFactor[]>
  /** 認証アプリを追加する(確定の前の段)。途中で止めた要素(unverified)は先に外す。失敗したら例外を投げる */
  enrollTotp(name: string): Promise<TotpEnrollment>
  /** 追加した要素を6桁で確定する(確定すると、このセッションは aal2 になる) */
  confirmTotp(id: string, code: string): Promise<AuthResult>
  /** 要素を外す(aal2 のセッションでだけ通る) */
  removeTotp(id: string): Promise<AuthResult>
  /**
   * パスワードを変える。currentPassword は今のパスワード(Supabase の「変更に今のパスワードを求める」設定が有効なら、
   * Auth が照合する。無効なら使われない)
   */
  setPassword(password: string, currentPassword: string): Promise<AuthResult>
  /** 表示名を変える。null で未設定に戻す。長すぎる値も normalizeDisplayName で null(未設定)になるので、呼ぶ側で先に長さを確かめる。変わったら watchSession で新しい値が届く */
  setDisplayName(name: string | null): Promise<AuthResult>
  /** ログアウトする。失敗しても例外は投げない(端末のセッションは消える) */
  signOut(): Promise<void>
  /**
   * 招待コードでアカウントを作る(docs/design-review/2026-12-13-invite.md)。account はアカウント名(ログイン ID と表示名)。
   * 通ればそのままログイン済み(aal1)になる。コードの検査は DB の登録の関門が行う
   */
  signUpWithInvite(account: string, password: string, code: string): Promise<AuthResult>
  /** ログイン中の人の app_users の行(オーナーか、認証アプリが必須か)。行が無ければ null、読めなければ例外を投げる */
  membership(): Promise<Membership | null>
}

export interface Membership {
  isOwner: boolean
  /** true なら、認証アプリの2段目が済むまで何も読めない(招待で入った人) */
  mfaRequired: boolean
}

export type InviteStatus = 'unused' | 'used' | 'expired' | 'revoked'

export interface InviteRow {
  id: string
  note: string
  createdAt: string
  expiresAt: string
  status: InviteStatus
  /** 使った人のアカウント名(使用済みのときだけ) */
  account: string | null
}

export interface MemberRow {
  userId: string
  /** 招待で入った人のアカウント名。オーナーは null */
  account: string | null
  isOwner: boolean
  joinedAt: string
}

/** 招待と利用者の管理(オーナーかつ aal2 のときだけ DB が通す)。どれも失敗したら例外を投げる */
export interface InvitesApi {
  /** 招待を作り、コード(16進 64 字)を返す。コードはこのときだけ受け取れる */
  create(note: string): Promise<string>
  list(): Promise<InviteRow[]>
  /** 未使用の招待を取り消す。取り消せたら true */
  revoke(id: string): Promise<boolean>
  members(): Promise<MemberRow[]>
  /** 利用者を外す(アカウントごと消える)。オーナーは外せない(false) */
  remove(userId: string): Promise<boolean>
}

/** パスワードの最短の長さ(詳細設計 9.3・9.4。Supabase の Minimum password length と同じ)。認証アプリの2段目が必須なので 8(ASVS V6.2.1・2026-12-14 オーナー決定) */
export const PASSWORD_MIN_LENGTH = 8

/** 公式フィードを読む期間(今から何日前まで)。トップの脆弱性ウォッチの「Critical n件(90日)」もこの値を出す(詳細設計 5.10.6) */
export const FEED_DAYS = 90

/** アカウントの保存(user_saves。詳細設計 7.2・7.3)。本人の行だけが RLS で見える。どれも失敗したら例外を投げる */
export interface SavesApi {
  /** 保存した記事の id(保存した順。古いものが先) */
  list(): Promise<string[]>
  /** 保存する(保存済みでも失敗にしない) */
  add(id: string): Promise<void>
  /** 保存から外す(無くても失敗にしない) */
  remove(id: string): Promise<void>
  /** 自分の保存をすべて消す */
  removeAll(): Promise<void>
  /** 端末の保存を移す(1回に IMPORT_CHUNK 件まで)。入れた件数を返す */
  importIds(ids: readonly string[]): Promise<number>
}

/** 開いた記事の記録(item_opens。詳細設計 7.5)。本人の行だけが RLS で見える */
export interface OpensApi {
  /** 開いたことを記録する(同じ日の2回目も失敗にしない)。失敗したら例外を投げる */
  record(id: string): Promise<void>
  /** 自分の記録をすべて消す */
  removeAll(): Promise<void>
}

/** import_saves に1回で渡す件数の上限(0004 の関数の上限と同じ) */
export const IMPORT_CHUNK = 500

export interface Backend {
  auth: AuthApi
  saves: SavesApi
  opens: OpensApi
  invites: InvitesApi
  /** ネタの一覧(新しい順・最大 1000 件)。読めなければ例外を投げる */
  loadItems(): Promise<Item[]>
  /** 公式フィード(sort_at が 90 日前以後、新しい順・最大 1000 件)。読めなければ FeedLoadError を投げる */
  loadFeed(): Promise<FeedEntry[]>
}

export interface SupabaseConfig {
  url: string
  publishableKey: string
}

/** 環境変数から接続先を作る。2つとも値があるときだけ返し、どちらかが無ければ null(今までどおり local-data → fixtures) */
export function supabaseConfigFrom(env: { VITE_SUPABASE_URL?: unknown; VITE_SUPABASE_PUBLISHABLE_KEY?: unknown }): SupabaseConfig | null {
  const url = typeof env.VITE_SUPABASE_URL === 'string' ? env.VITE_SUPABASE_URL.trim() : ''
  const publishableKey = typeof env.VITE_SUPABASE_PUBLISHABLE_KEY === 'string' ? env.VITE_SUPABASE_PUBLISHABLE_KEY.trim() : ''
  if (url === '' || publishableKey === '') return null
  return { url, publishableKey }
}

const ERROR_CODE_PATTERN = /^[A-Za-z0-9_]{1,64}$/

/** エラーの code(認証は otp_expired、表の読み込みは PGRST301 など)を、画面に添えてよい形(英数字と _ だけ、64 文字まで)のときだけ返す */
export function safeErrorCode(value: unknown): string | undefined {
  return typeof value === 'string' && ERROR_CODE_PATTERN.test(value) ? value : undefined
}

const FEED_LOAD_FAILED = '公式フィードを読み込めませんでした'

/** 公式フィードの読み込みの失敗。文言は決まった文に、検査を通った code だけを添える(サーバーの文言は持たない) */
export class FeedLoadError extends Error {
  constructor(code: string | undefined) {
    super(code === undefined ? FEED_LOAD_FAILED : `${FEED_LOAD_FAILED}(${code})`)
    this.name = 'FeedLoadError'
  }
}

/** loadFeed の失敗を画面に出す文にする。FeedLoadError のほか(通信の例外など)は、中身を出さずに決まった文だけ */
export function feedErrorMessage(error: unknown): string {
  return error instanceof FeedLoadError ? error.message : FEED_LOAD_FAILED
}

const INVALID_CODE = new Set(['otp_expired', 'mfa_verification_failed', 'mfa_challenge_expired'])
const INVALID_CREDENTIALS = new Set(['invalid_credentials'])
const WEAK_PASSWORD = new Set(['weak_password', 'same_password'])
const REAUTH_NEEDED = new Set(['reauthentication_needed'])
const RATE_LIMIT = new Set(['over_email_send_rate_limit', 'over_request_rate_limit', 'over_sms_send_rate_limit'])
// shouldCreateUser: false で、登録されていないメールアドレスに送ったとき(新規登録の無効も含む)
const NEEDS_AAL2 = new Set(['insufficient_aal'])
const WRONG_CURRENT_PASSWORD = new Set(['current_password_required', 'current_password_mismatch'])
const SESSION_EXPIRED = new Set(['session_not_found', 'session_expired', 'refresh_token_not_found', 'refresh_token_already_used', 'bad_jwt', 'no_authorization', 'user_not_found_in_session', 'AuthSessionMissingError', 'AuthInvalidTokenResponseError'])
const NOT_ALLOWED = new Set(['otp_disabled', 'signup_disabled', 'user_not_found', 'email_address_not_authorized', 'email_address_invalid'])

/** supabase-js の認証エラー(name・code・status を持つ)を、画面の文言の種類に分ける */
export function classifyAuthError(error: unknown): AuthResult & { ok: false } {
  const record = typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : {}
  // code の無いエラー(supabase-js が自分で作るもの。AuthSessionMissingError など)は、名前と HTTP の状態を代わりに添える
  // (理由の分からない「できませんでした」だけにしないため。どちらも英数字の決まった形だけを通す)
  const name = typeof record.name === 'string' && /^[A-Za-z]{1,60}Error$/.test(record.name) ? record.name : undefined
  const status = typeof record.status === 'number' && Number.isInteger(record.status) && record.status > 0 && record.status < 600 ? record.status : undefined
  const code = safeErrorCode(record.code) ?? (name === undefined ? undefined : status === undefined ? name : `${name}_${status}`)
  if (code !== undefined && NEEDS_AAL2.has(code)) return { ok: false, reason: 'needs-aal2', code }
  if (code !== undefined && WRONG_CURRENT_PASSWORD.has(code)) return { ok: false, reason: 'wrong-current-password', code }
  if ((code !== undefined && SESSION_EXPIRED.has(code)) || name === 'AuthSessionMissingError' || name === 'AuthInvalidTokenResponseError') return { ok: false, reason: 'session-expired', code }
  // 通信そのものが失敗した(supabase-js は AuthRetryableFetchError を返す。status は 0 のことがある)。
  // supabase-js は 500〜530 の応答も AuthRetryableFetchError にするが、500 はサーバーが断った結果(使えない招待の登録など)なので
  // 通信の失敗にしない。502〜504 は途中の中継の失敗なので通信の失敗のまま
  const retryable = record.name === 'AuthRetryableFetchError' && (status === undefined || (status >= 502 && status <= 504))
  if (retryable || record.status === 0) return { ok: false, reason: 'network', code }
  if (code !== undefined && INVALID_CODE.has(code)) return { ok: false, reason: 'invalid-code', code }
  if (code !== undefined && INVALID_CREDENTIALS.has(code)) return { ok: false, reason: 'invalid-credentials', code }
  if (code !== undefined && WEAK_PASSWORD.has(code)) return { ok: false, reason: 'weak-password', code }
  if (code !== undefined && REAUTH_NEEDED.has(code)) return { ok: false, reason: 'reauth-needed', code }
  if ((code !== undefined && RATE_LIMIT.has(code)) || record.status === 429) return { ok: false, reason: 'rate-limit', code }
  if (code !== undefined && NOT_ALLOWED.has(code)) return { ok: false, reason: 'not-allowed', code }
  return { ok: false, reason: 'unknown', code }
}
