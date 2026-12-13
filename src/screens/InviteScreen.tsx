// 招待の受け取り(docs/design-review/2026-12-13-invite.md)。招待の QR から開いた人が、アカウント名とパスワードを決めてアカウントを作る。
// コードの検査は DB の登録の関門が行う(1回だけ・期限・取り消し)。ここはコードを受け取って Auth に渡すだけで、コードは画面に出さない。
// 作れたらそのままログイン済みになり、次に認証アプリの登録を求める(App の MfaSetupGate)
import { useState, type FormEvent } from 'react'
import { BrandMark } from '../components/BrandMark.tsx'
import { PASSWORD_MIN_LENGTH, type AuthApi, type AuthResult } from '../data/backend.ts'
import { ACCOUNT_NAME_PATTERN, ACCOUNT_NAME_RULE } from '../lib/loginId.ts'
import { COMMON_PASSWORD_TEXT, isCommonPassword } from '../lib/commonPasswords.ts'
import pageStyles from '../components/page.module.css'
import styles from './LoginScreen.module.css'

const TAKEN = new Set(['user_already_exists', 'email_exists'])

/** 作れなかった理由の文。DB の関門で止まったとき(コードが使えない)は Auth が決まった code を返さないので、分からない失敗はその文にする */
export function inviteFailureText(result: AuthResult & { ok: false }): string {
  if (result.code !== undefined && TAKEN.has(result.code)) return 'このアカウント名はすでに使われています。別の名前にしてください。'
  switch (result.reason) {
    case 'weak-password':
      return `このパスワードは使えません。${PASSWORD_MIN_LENGTH}文字以上で、推測されにくいものにしてください。`
    case 'network':
      return '通信に失敗しました。電波の状態を確かめて、もう一度試してください。'
    case 'rate-limit':
      return '回数の上限に達しました。しばらく待ってから、もう一度試してください。'
    default:
      return 'この招待は使えません。期限が切れたか、すでに使われています。招待した人に新しい QR コードをもらってください。'
  }
}

interface InviteScreenProps {
  auth: AuthApi
  code: string
  /** ログイン画面へ(招待を使わない) */
  onCancel: () => void
}

export function InviteScreen({ auth, code, onCancel }: InviteScreenProps) {
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const name = account.trim().toLowerCase()
  const nameOk = ACCOUNT_NAME_PATTERN.test(name)
  const lengthOk = password.length >= PASSWORD_MIN_LENGTH
  const same = password === confirm
  const canSubmit = !busy && nameOk && lengthOk && same

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!canSubmit) {
      if (!nameOk) setMessage(`アカウント名は${ACCOUNT_NAME_RULE}にしてください。`)
      else if (!lengthOk) setMessage(`パスワードは${PASSWORD_MIN_LENGTH}文字以上にしてください。`)
      else if (!same) setMessage('確認用のパスワードが一致しません。')
      return
    }
    setBusy(true)
    let common: boolean
    try {
      common = await isCommonPassword(password)
    } catch {
      setBusy(false)
      setMessage('通信に失敗しました。電波の状態を確かめて、もう一度試してください。')
      return
    }
    if (common) {
      setBusy(false)
      setPassword('')
      setConfirm('')
      setMessage(COMMON_PASSWORD_TEXT)
      return
    }
    setMessage('アカウントを作成しています…')
    const result = await auth.signUpWithInvite(name, password, code)
    if (result.ok) return // ログイン済みの知らせで画面が変わる
    setBusy(false)
    setPassword('')
    setConfirm('')
    setMessage(inviteFailureText(result))
  }

  return (
    <main id="main" className={styles.page}>
      <div className={styles.panel}>
        <div className={styles.brand}>
          <BrandMark />
          <span className={styles.brandName}>NODAL</span>
        </div>
        <h1 className={pageStyles.heading}>アカウントを作成</h1>
        <p className={styles.sentTo}>招待を受け取りました。ログインに使うアカウント名とパスワードを決めてください。</p>
        <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate>
          <label className={styles.label} htmlFor="invite-account">
            アカウント名
          </label>
          <input
            id="invite-account"
            className={styles.input}
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={20}
            aria-describedby="invite-account-rule"
            required
            value={account}
            onChange={(event) => {
              setAccount(event.target.value)
            }}
          />
          <p id="invite-account-rule" className={styles.hint}>
            {ACCOUNT_NAME_RULE}。ほかの人にも表示されます。あとから変えられません。
          </p>
          <label className={styles.label} htmlFor="invite-password">
            パスワード
          </label>
          <input
            id="invite-password"
            className={styles.input}
            type="password"
            autoComplete="new-password"
            aria-describedby="invite-password-rule"
            required
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
            }}
          />
          <p id="invite-password-rule" className={styles.hint}>
            {PASSWORD_MIN_LENGTH}文字以上
          </p>
          <label className={styles.label} htmlFor="invite-confirm">
            パスワードをもう一度
          </label>
          <input
            id="invite-confirm"
            className={styles.input}
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(event) => {
              setConfirm(event.target.value)
            }}
          />
          <button type="submit" className={styles.primary} disabled={busy}>
            アカウントを作成
          </button>
          <p className={styles.hint}>この招待は1回だけ使えます。保存した記事などの利用の記録は、運営者が見られます。</p>
          <div className={styles.actions}>
            <button type="button" className={pageStyles.textLink} disabled={busy} onClick={onCancel}>
              アカウントをお持ちの方はログイン
            </button>
          </div>
        </form>
        <p className={styles.status} role="status" aria-live="polite">
          {message}
        </p>
      </div>
    </main>
  )
}
