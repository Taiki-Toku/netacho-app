// アカウント名(招待で入った人のログイン ID と表示名。docs/design-review/2026-12-13-invite.md)。
// Supabase Auth はメールアドレスが要るので、内部では「アカウント名@nodal.invalid」を使う(.invalid は届かないと決まっている名前)。
// 画面にこの形は出さない。DB の 0009 のトリガーも同じ形だけを受ける

export const INVITE_EMAIL_DOMAIN = 'nodal.invalid'
export const ACCOUNT_NAME_PATTERN = /^[a-z0-9_]{3,20}$/
export const ACCOUNT_NAME_RULE = '英小文字・数字・_ の3〜20字'

/** ログインの欄の値を、Auth に渡すメールアドレスにする。@ を含めばメールアドレスのまま、無ければアカウント名として内部の形にする */
export function loginEmailOf(value: string): string {
  const trimmed = value.trim()
  return trimmed.includes('@') ? trimmed : `${trimmed.toLowerCase()}@${INVITE_EMAIL_DOMAIN}`
}

/** 内部の形のメールアドレスならアカウント名を返す。ほかは null(オーナーはメールアドレスのまま出す) */
export function accountNameOf(email: string | null): string | null {
  if (email === null) return null
  const suffix = `@${INVITE_EMAIL_DOMAIN}`
  if (!email.endsWith(suffix)) return null
  const name = email.slice(0, -suffix.length)
  return ACCOUNT_NAME_PATTERN.test(name) ? name : null
}

/** 招待コード(16進 64 字)。DB の create_invite が作る形 */
export const INVITE_CODE_PATTERN = /^[0-9a-f]{64}$/
