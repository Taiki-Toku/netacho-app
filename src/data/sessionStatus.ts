// セッションから、ログインの状態(ログアウト/2段目待ち/ログイン済み)を決める(詳細設計 9.3)。
// supabase-js の onAuthStateChange の中では await できないため、セッションの中身だけで同期に決める。
// supabase-js の getAuthenticatorAssuranceLevel と同じ考え方:今の段は JWT の aal、次の段は verified の要素があれば aal2。
// ここでの判定は画面の出し分けだけに使う。データを守るのは DB の RLS(0007 の is_app_user)
import type { SessionStatus } from './backend.ts'

interface SessionLike {
  access_token: string
  user: { factors?: readonly { status: string }[] | null }
}

/** JWT の中身(2つ目の部分)から aal を取り出す。読めなければ null(署名は確かめない。表示の判断だけに使う) */
export function aalOf(accessToken: string): string | null {
  const payload = accessToken.split('.')[1]
  if (payload === undefined || payload === '') return null
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const json: unknown = JSON.parse(atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')))
    if (typeof json !== 'object' || json === null) return null
    const aal = (json as Record<string, unknown>).aal
    return typeof aal === 'string' ? aal : null
  } catch {
    return null
  }
}

export function sessionStatus(session: SessionLike | null): SessionStatus {
  if (session === null) return 'signed-out'
  const hasVerified = (session.user.factors ?? []).some((factor) => factor.status === 'verified')
  if (hasVerified && aalOf(session.access_token) !== 'aal2') return 'needs-second-step'
  return 'signed-in'
}
