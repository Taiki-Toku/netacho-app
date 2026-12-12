// 設定の画面の「ログインの方法」(詳細設計 9.3):認証アプリは利用者が好きなものを使う(特定のアプリに寄せない)。パスワードを決める・変える、認証アプリ(TOTP)を足す・外す。
// パスワードと秘密の文字列は画面の欄にだけ置き、保存・ログには出さない。秘密の文字列は追加の途中だけ出し、確定したら手放す
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { PASSWORD_MIN_LENGTH, type AuthApi, type AuthResult, type TotpEnrollment, type TotpFactor } from '../data/backend.ts'
import { otpauthHref } from '../lib/safeUrl.ts'
import pageStyles from './page.module.css'
import styles from './LoginMethods.module.css'

const CODE_LENGTH = 6
const NAME_MAX = 32

function digitsOnly(value: string): string {
  return value.normalize('NFKC').replace(/\D/g, '').slice(0, CODE_LENGTH)
}

function failureText(result: AuthResult & { ok: false }): string {
  switch (result.reason) {
    case 'invalid-code':
      return 'コードが正しくないか、有効期限が切れています。認証アプリに今表示されているコードを入力してください。'
    case 'weak-password':
      return 'このパスワードは使えません。短い、よく使われている、または前と同じパスワードです。'
    case 'reauth-needed':
      return '変更するには、メールのコードでログインし直してから、もう一度お試しください。'
    case 'needs-aal2':
      return 'この操作には、認証アプリのコードでのログインが必要です。ログアウトし、パスワードとコードでログインし直してから、もう一度お試しください。'
    case 'session-expired':
      return 'ログインの有効期限が切れています。ログアウトしてログインし直してから、もう一度お試しください。'
    case 'rate-limit':
      return '試行回数の上限に達しました。しばらく待ってから、もう一度お試しください。'
    case 'network':
      return '通信できませんでした。接続を確認して、もう一度お試しください。'
    case 'invalid-credentials':
    case 'not-allowed':
    case 'unknown':
      return `できませんでした。画面を読み込み直して、もう一度お試しください。続く場合は、エラーコード ${result.code ?? 'なし'} をお知らせください。`
  }
}

export function LoginMethods({ auth, email }: { auth: AuthApi; email: string | null }) {
  const [factors, setFactors] = useState<TotpFactor[] | null>(null)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [reveal, setReveal] = useState(false)
  const [name, setName] = useState('')
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const reload = useCallback(async () => {
    try {
      setFactors((await auth.listTotp()).filter((factor) => factor.verified))
    } catch {
      setNotice('認証アプリの一覧を読み込めませんでした。')
    }
  }, [auth])

  useEffect(() => {
    let alive = true
    auth.listTotp().then(
      (list) => {
        if (alive) setFactors(list.filter((factor) => factor.verified))
      },
      () => {
        if (alive) setNotice('認証アプリの一覧を読み込めませんでした。')
      },
    )
    return () => {
      alive = false
    }
  }, [auth])

  const longEnough = password.length >= PASSWORD_MIN_LENGTH
  const matches = password !== '' && password === confirmation
  const canSave = !busy && longEnough && matches

  async function savePassword(event: FormEvent) {
    event.preventDefault()
    if (!canSave) return
    setBusy(true)
    const result = await auth.setPassword(password)
    setBusy(false)
    setPassword('')
    setConfirmation('')
    setReveal(false)
    setNotice(result.ok ? 'パスワードを変更しました。' : failureText(result))
  }

  async function startEnroll(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (busy || trimmed === '') return
    setBusy(true)
    try {
      setEnrollment(await auth.enrollTotp(trimmed))
      setCode('')
      setNotice('')
    } catch {
      // 例外の文言(supabase-js の内部の文など)は出さない
      setNotice('認証アプリを追加できませんでした。しばらく待ってから、もう一度お試しください。')
    }
    setBusy(false)
  }

  async function copySecret(secret: string) {
    try {
      await navigator.clipboard.writeText(secret)
      // コピーした秘密は、ユニバーサルクリップボードでほかの端末に渡ることがあるため、上書きを勧める
      setNotice('セットアップキーをコピーしました。認証アプリに貼り付けたあと、別の文字をコピーしてクリップボードから消してください。')
    } catch {
      setNotice('コピーできませんでした。セットアップキーを長押しして選択してください。')
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault()
    if (busy || enrollment === null || code.length !== CODE_LENGTH) return
    setBusy(true)
    const result = await auth.confirmTotp(enrollment.id, code)
    setBusy(false)
    setCode('')
    if (!result.ok) {
      setNotice(failureText(result))
      return
    }
    setEnrollment(null)
    setName('')
    setNotice('認証アプリを登録しました。次回から、パスワードのあとにコードを入力します。')
    await reload()
  }

  async function remove(factor: TotpFactor) {
    const label = factor.name === '' ? '名前なし' : factor.name
    if (busy || !window.confirm(`「${label}」を削除しますか?このアプリのコードではログインできなくなります。`)) return
    setBusy(true)
    const result = await auth.removeTotp(factor.id)
    setBusy(false)
    setNotice(result.ok ? `「${label}」を削除しました。` : failureText(result))
    if (result.ok) await reload()
  }

  const href = enrollment?.uri != null ? otpauthHref(enrollment.uri) : null
  const inputType = reveal ? 'text' : 'password'

  return (
    <div className={styles.methods}>
      <h3 className={styles.subhead}>パスワード</h3>
      <form className={styles.form} onSubmit={(event) => void savePassword(event)}>
        {/* パスワードマネージャーが、どのアカウントのパスワードかを結び付けられるように、メールアドレスを隠して置く */}
        <input className="visually-hidden" type="email" name="username" autoComplete="username" value={email ?? ''} readOnly tabIndex={-1} aria-hidden="true" />
        <label className={styles.label} htmlFor="settings-password">
          新しいパスワード
        </label>
        <div className={styles.passwordRow}>
          <input
            id="settings-password"
            className={styles.input}
            type={inputType}
            name="new-password"
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            minLength={PASSWORD_MIN_LENGTH}
            aria-describedby="settings-password-rules"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
            }}
          />
          <button
            type="button"
            className={styles.reveal}
            aria-pressed={reveal}
            aria-controls="settings-password settings-password-confirm"
            onClick={() => {
              setReveal((value) => !value)
            }}
          >
            {reveal ? '隠す' : '表示'}
          </button>
        </div>
        <label className={styles.label} htmlFor="settings-password-confirm">
          新しいパスワードを再入力
        </label>
        <input
          id="settings-password-confirm"
          className={styles.input}
          type={inputType}
          name="new-password-confirm"
          autoComplete="new-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={confirmation}
          onChange={(event) => {
            setConfirmation(event.target.value)
          }}
        />
        <ul id="settings-password-rules" className={styles.rules} aria-label="パスワードの条件">
          <li className={longEnough ? styles.met : styles.unmet}>
            {PASSWORD_MIN_LENGTH}文字以上
            <span className="visually-hidden">{longEnough ? '、満たしています' : '、まだ満たしていません'}</span>
          </li>
          <li className={matches ? styles.met : styles.unmet}>
            2つの入力が一致
            <span className="visually-hidden">{matches ? '、満たしています' : '、まだ満たしていません'}</span>
          </li>
        </ul>
        <p className={styles.note}>パスワードマネージャーで生成した、ほかで使っていないパスワードをおすすめします。</p>
        <button type="submit" className={styles.button} disabled={!canSave}>
          パスワードを変更
        </button>
      </form>

      <h3 className={styles.subhead}>認証アプリ</h3>
      {factors === null ? null : factors.length === 0 ? (
        <p className={styles.text}>まだ登録されていません。登録すると、ログインのときにパスワードのあとで6桁のコードを入力します。</p>
      ) : (
        <ul className={styles.factors} aria-label="登録済みの認証アプリ">
          {factors.map((factor) => (
            <li key={factor.id} className={styles.factor}>
              <span>{factor.name === '' ? '名前なし' : factor.name}</span>
              <button type="button" className={pageStyles.textLink} disabled={busy} onClick={() => void remove(factor)}>
                削除
              </button>
            </li>
          ))}
        </ul>
      )}

      {enrollment === null ? (
        <form className={styles.form} onSubmit={(event) => void startEnroll(event)}>
          <label className={styles.label} htmlFor="settings-totp-name">
            名前
          </label>
          <input
            id="settings-totp-name"
            className={styles.input}
            type="text"
            autoComplete="off"
            placeholder="例: iPhone"
            maxLength={NAME_MAX}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
            }}
          />
          <button type="submit" className={styles.button} disabled={busy || name.trim() === ''}>
            認証アプリを追加
          </button>
        </form>
      ) : (
        <form className={styles.form} onSubmit={(event) => void confirm(event)}>
          <p className={styles.text}>認証アプリでこのアカウントを追加し、表示された6桁のコードを入力してください。</p>
          {enrollment.qr !== null ? (
            <figure className={styles.qrFigure}>
              <svg
                className={styles.qr}
                role="img"
                aria-label="認証アプリで読み取る QR コード"
                viewBox={`0 0 ${enrollment.qr.size} ${enrollment.qr.size}`}
                shapeRendering="crispEdges"
              >
                <rect className={styles.qrLight} width={enrollment.qr.size} height={enrollment.qr.size} />
                <path className={styles.qrDark} d={enrollment.qr.path} />
              </svg>
              <figcaption className={styles.note}>別の端末の認証アプリで QR コードをスキャンします。</figcaption>
            </figure>
          ) : null}
          {href !== null ? (
            <>
              <a className={styles.button} href={href}>
                認証アプリで開く
              </a>
              <p className={styles.note}>開くアプリは端末の設定で決まります。目的のアプリが開かない場合は、セットアップキーを使ってください。</p>
            </>
          ) : null}
          <p className={styles.label}>セットアップキー</p>
          <code className={styles.secret}>{enrollment.secret}</code>
          <button type="button" className={styles.button} onClick={() => void copySecret(enrollment.secret)}>
            セットアップキーをコピー
          </button>
          <label className={styles.label} htmlFor="settings-totp-code">
            6桁のコード
          </label>
          <input
            id="settings-totp-code"
            className={styles.input}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={CODE_LENGTH}
            value={code}
            onChange={(event) => {
              setCode(digitsOnly(event.target.value))
            }}
          />
          <button type="submit" className={styles.button} disabled={busy || code.length !== CODE_LENGTH}>
            確認
          </button>
          <button
            type="button"
            className={pageStyles.textLink}
            disabled={busy}
            onClick={() => {
              setEnrollment(null)
              setCode('')
              setNotice('')
            }}
          >
            キャンセル
          </button>
        </form>
      )}

      <p className={styles.status} aria-live="polite">
        {notice}
      </p>
      <p className={styles.note}>
        認証アプリはスマホと PC など2台に登録しておくと、片方をなくしてもログインできます。メールのコードは、パスワードを忘れたときなどの予備です。
      </p>
    </div>
  )
}
