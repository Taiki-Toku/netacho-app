// パスワードを再設定(詳細設計 9.3):現在のパスワードと、新しいパスワード(確認つき)
// 現在のパスワードは Auth に渡す(Supabase の「変更に今のパスワードを求める」設定が有効なら Auth が照合する)。
// パスワードは画面の欄にだけ置き、保存・ログには出さない。送ったら欄を空にする
import { useState, type FormEvent } from 'react'
import { hrefFor } from '../../app/router.ts'
import { PASSWORD_MIN_LENGTH, type AuthApi } from '../../data/backend.ts'
import { Icon } from '../../components/Icon.tsx'
import pageStyles from '../../components/page.module.css'
import { failureText } from './securityText.ts'
import styles from './security.module.css'
import { accountNameOf } from '../../lib/loginId.ts'
import { COMMON_PASSWORD_TEXT, isCommonPassword } from '../../lib/commonPasswords.ts'

export function PasswordScreen({ auth, email }: { auth: AuthApi; email: string | null }) {
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const mismatch = confirmation !== '' && password !== confirmation
  const canSubmit = !busy && current !== '' && password.length >= PASSWORD_MIN_LENGTH && password === confirmation
  const securityHref = hrefFor({ name: 'account', page: 'security' })

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!canSubmit) return
    setBusy(true)
    let common: boolean
    try {
      common = await isCommonPassword(password)
    } catch {
      setBusy(false)
      setNotice('通信に失敗しました。電波の状態を確かめて、もう一度試してください。')
      return
    }
    if (common) {
      setBusy(false)
      setPassword('')
      setConfirmation('')
      setNotice(COMMON_PASSWORD_TEXT)
      return
    }
    const result = await auth.setPassword(password, current)
    setBusy(false)
    setCurrent('')
    setPassword('')
    setConfirmation('')
    setNotice(result.ok ? 'パスワードを再設定しました。' : failureText(result))
  }

  return (
    <section aria-labelledby="password-title">
      <a className={styles.back} href={securityHref} aria-label="ログインとセキュリティに戻る">
        <Icon name="back" />
        ログインとセキュリティ
      </a>
      <h1 id="password-title" className={pageStyles.heading} tabIndex={-1}>
        パスワードを再設定
      </h1>
      <p className={styles.lead}>新しいパスワードを設定します。</p>

      <form className={styles.card} onSubmit={(event) => void submit(event)}>
        <p className={styles.cardLabel}>ACCOUNT VERIFICATION</p>
        {/* パスワードマネージャーが、どのアカウントのパスワードかを結び付けられるように、メールアドレスを隠して置く */}
        <input className="visually-hidden" type="text" name="username" autoComplete="username" value={accountNameOf(email) ?? email ?? ''} readOnly tabIndex={-1} aria-hidden="true" />
        <div className={styles.field}>
          <label className={styles.label} htmlFor="password-current">
            現在のパスワード
          </label>
          <input
            id="password-current"
            className={styles.input}
            type="password"
            name="current-password"
            autoComplete="current-password"
            placeholder="現在のパスワード"
            value={current}
            onChange={(event) => {
              setCurrent(event.target.value)
            }}
          />
        </div>
        <hr className={styles.divider} />
        <div className={styles.field}>
          <label className={styles.label} htmlFor="password-new">
            新しいパスワード
          </label>
          <input
            id="password-new"
            className={styles.input}
            type="password"
            name="new-password"
            autoComplete="new-password"
            minLength={PASSWORD_MIN_LENGTH}
            placeholder={`${PASSWORD_MIN_LENGTH}文字以上`}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
            }}
          />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="password-confirm">
            新しいパスワードを確認
          </label>
          <input
            id="password-confirm"
            className={styles.input}
            type="password"
            name="new-password-confirm"
            autoComplete="new-password"
            placeholder="もう一度入力"
            aria-invalid={mismatch}
            aria-describedby={mismatch ? 'password-mismatch' : undefined}
            value={confirmation}
            onChange={(event) => {
              setConfirmation(event.target.value)
            }}
          />
        </div>
        {mismatch ? (
          <p id="password-mismatch" className={styles.error}>
            新しいパスワードが一致しません。
          </p>
        ) : null}
        <p className={styles.hint}>他のサービスと異なる、推測されにくいパスワードをおすすめします。</p>
        <div className={styles.actions}>
          <a className={styles.secondary} href={securityHref}>
            キャンセル
          </a>
          <button type="submit" className={styles.primary} disabled={!canSubmit}>
            再設定内容を確認
          </button>
        </div>
        <p className={styles.status} aria-live="polite">
          {notice}
        </p>
      </form>
    </section>
  )
}
