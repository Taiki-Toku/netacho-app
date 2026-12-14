// ログイン(Supabase モードで、セッションが無いとき・2段目がまだのときだけ出す。詳細設計 9.3)。
// ふだんは メールアドレス+パスワード → 認証アプリの6桁(登録済みなら)。
// 予備:メールに届く6桁のコード(1. メールアドレスを入れて「コードを送る」 2. 届いたコードを入れる。送り直しは 60 秒あとから)。
// 予備で入っても、認証アプリを登録済みなら6桁を求める(データを守るのは DB の RLS。0007)
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { BrandMark } from '../components/BrandMark.tsx'
import type { AuthApi, AuthResult } from '../data/backend.ts'
import { loginEmailOf } from '../lib/loginId.ts'
import pageStyles from '../components/page.module.css'
import styles from './LoginScreen.module.css'

export const RESEND_WAIT_SECONDS = 60
const CODE_LENGTH = 6

/** sending:メールのコードを送る・確かめる段のとき true(回数の上限の文言を分ける) */
function failureMessage(result: AuthResult & { ok: false }, sending = false): string {
  switch (result.reason) {
    case 'invalid-code':
      return 'コードが違うか、期限が切れています。'
    case 'invalid-credentials':
      return 'アカウントかパスワードが違います。'
    case 'rate-limit':
      return sending ? 'コードを送る回数の上限に達しました。しばらく待ってから、もう一度試してください。' : '回数の上限に達しました。しばらく待ってから、もう一度試してください。'
    case 'not-allowed':
      // ログイン画面の送信では使わない(送れたときと同じ表示にする)。届くのは予期しない段で返ったときだけ
      return 'ログインできませんでした。'
    case 'network':
      return '通信に失敗しました。電波の状態を確かめて、もう一度試してください。'
    case 'session-expired':
      return 'ログインの途中で時間が切れました。「ログイン画面に戻る」から入り直してください。'
    case 'needs-aal2':
    case 'wrong-current-password':
    case 'weak-password':
    case 'reauth-needed':
    case 'unknown':
      // ログイン画面では、supabase-js が作る名前の記号(AuthApiError_400 など)は出さない(登録の有無の見分けに使われないように)
      return result.code === undefined || /Error(_\d+)?$/.test(result.code) ? 'ログインできませんでした。' : `ログインできませんでした(${result.code})。`
  }
}

interface LoginScreenProps {
  auth: AuthApi
  onSignedIn: () => void
  /** true:1段目は済んでいて、認証アプリの6桁だけが要る(開き直したときなど)。最初の表示だけで読む(変わるときは呼ぶ側が key で作り直す) */
  secondStep?: boolean
}

type Step = 'password' | 'email' | 'code' | 'totp'

/** 6桁の欄:数字以外は入れない(全角の数字・空白・ハイフンを貼り付けても、半角の数字だけが残る) */
function digitsOnly(value: string): string {
  return value.normalize('NFKC').replace(/\D/g, '').slice(0, CODE_LENGTH)
}

export function LoginScreen({ auth, onSignedIn, secondStep = false }: LoginScreenProps) {
  const [step, setStep] = useState<Step>(secondStep ? 'totp' : 'password')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [totp, setTotp] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  // 送り直せるようになる時刻と、今の時刻(1秒ごとに進める)。
  // 残りは時刻の差から出す(iPhone で裏に回ってタイマーが止まっても、戻ったときに正しい残りになる)
  const [resendAt, setResendAt] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000))
  const emailRef = useRef<HTMLInputElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)
  const totpRef = useRef<HTMLInputElement>(null)
  const firstStep = useRef(true)

  // 欄が切り替わったら、新しい欄に入力の位置を移す(iPhone はすぐにキーボードとコードの候補を出す)。最初の表示では動かさない
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false
      return
    }
    const target = step === 'code' ? codeRef.current : step === 'totp' ? totpRef.current : emailRef.current
    target?.focus()
  }, [step])

  useEffect(() => {
    if (resendAt <= Date.now()) return
    const timer = window.setInterval(() => {
      const time = Date.now()
      setNow(time)
      if (time >= resendAt) window.clearInterval(timer)
    }, 1000)
    return () => {
      window.clearInterval(timer)
    }
  }, [resendAt])

  async function send() {
    setBusy(true)
    setMessage('確認コードを送信しています…')
    const result = await auth.sendCode(email.trim())
    setBusy(false)
    // 登録されていないアドレス(not-allowed)も、送れたときと同じ表示にする。
    // 表示が分かれると、外からアドレスを入れて登録の有無を確かめられるため(利用者の列挙。ASVS V6.3.8)。
    // そのアドレスにはメールが届かず、どのコードを入れても「コードが違う」になる
    if (result.ok || result.reason === 'not-allowed') {
      setStep('code')
      setCode('')
      const time = Date.now()
      setNow(time)
      setResendAt(time + RESEND_WAIT_SECONDS * 1000)
      setMessage('登録済みのメールアドレスなら、確認コードを送信しました。メールに記載された6桁のコードを入力してください。')
    } else {
      setMessage(failureMessage(result, true))
    }
  }

  // 1段目が済んだら、認証アプリが要るかを確かめる。要れば6桁の欄へ、要らなければログイン済み
  async function afterFirstStep() {
    if (await auth.needsSecondStep()) {
      setBusy(false)
      setPassword('')
      setCode('')
      setStep('totp')
      setMessage('')
      return
    }
    onSignedIn()
  }

  async function verify() {
    setBusy(true)
    setMessage('確認しています…')
    const result = await auth.verifyCode(email.trim(), code)
    if (result.ok) {
      await afterFirstStep()
      return
    }
    setBusy(false)
    setMessage(failureMessage(result, true))
  }

  async function signInWithPassword() {
    setBusy(true)
    setMessage('確認しています…')
    // 招待で入った人はアカウント名で入る(@ が無ければ内部のメールアドレスの形にする)
    const result = await auth.signInWithPassword(loginEmailOf(email), password)
    if (result.ok) {
      await afterFirstStep()
      return
    }
    setBusy(false)
    setPassword('')
    setMessage(failureMessage(result))
  }

  async function verifyTotp() {
    setBusy(true)
    setMessage('確認しています…')
    const result = await auth.verifyTotp(totp)
    if (result.ok) {
      onSignedIn()
      return
    }
    setBusy(false)
    setTotp('')
    setMessage(failureMessage(result))
  }

  function onSubmitPassword(event: FormEvent) {
    event.preventDefault()
    if (!busy && password !== '') void signInWithPassword()
  }

  function onSubmitTotp(event: FormEvent) {
    event.preventDefault()
    if (!busy && totp.length === CODE_LENGTH) void verifyTotp()
  }

  function onSubmitEmail(event: FormEvent) {
    event.preventDefault()
    if (!busy && wait === 0) void send()
  }

  function onSubmitCode(event: FormEvent) {
    event.preventDefault()
    if (!busy && code.length === CODE_LENGTH) void verify()
  }

  function goToStep(next: Step) {
    setStep(next)
    setPassword('')
    setCode('')
    setMessage('')
  }

  // 2段目をやめる:1段目のセッションも捨てて、ログイン画面に戻る
  function startOver() {
    setBusy(true)
    void auth.signOut().finally(() => {
      setBusy(false)
      setTotp('')
      setStep('password')
      setMessage('')
    })
  }

  return (
    <main id="main" className={styles.page}>
      <div className={styles.panel}>
        <div className={styles.brand}>
          <BrandMark />
          <span className={styles.brandName}>NODAL</span>
        </div>
        <h1 className={pageStyles.heading}>ログイン</h1>
        {step === 'password' ? (
          <form className={styles.form} onSubmit={onSubmitPassword}>
            <label className={styles.label} htmlFor="login-email">
              メールアドレスまたはアカウント名
            </label>
            <input
              ref={emailRef}
              id="login-email"
              className={styles.input}
              type="text"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="username"
              required
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
              }}
            />
            <label className={styles.label} htmlFor="login-password">
              パスワード
            </label>
            <input
              id="login-password"
              className={styles.input}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => {
                setPassword(event.target.value)
              }}
            />
            <button type="submit" className={styles.primary} disabled={busy || password === ''}>
              ログイン
            </button>
            <div className={styles.actions}>
              <button type="button" className={pageStyles.textLink} disabled={busy} onClick={() => { goToStep('email') }}>
                メールで確認コードを受け取る
              </button>
            </div>
          </form>
        ) : step === 'totp' ? (
          <form className={styles.form} onSubmit={onSubmitTotp}>
            <p className={styles.sentTo}>2段階認証のため、認証アプリに表示されている6桁の確認コードを入力してください。</p>
            <label className={styles.label} htmlFor="login-totp">
              確認コード
            </label>
            <input
              ref={totpRef}
              id="login-totp"
              className={styles.input}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={CODE_LENGTH}
              required
              value={totp}
              onChange={(event) => {
                setTotp(digitsOnly(event.target.value))
              }}
            />
            <button type="submit" className={styles.primary} disabled={busy || totp.length !== CODE_LENGTH}>
              確認
            </button>
            <div className={styles.actions}>
              <button type="button" className={pageStyles.textLink} disabled={busy} onClick={startOver}>
                ログイン画面に戻る
              </button>
            </div>
          </form>
        ) : step === 'email' ? (
          <form className={styles.form} onSubmit={onSubmitEmail}>
            <label className={styles.label} htmlFor="login-email">
              メールアドレス
            </label>
            <input
              ref={emailRef}
              id="login-email"
              className={styles.input}
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
              }}
            />
            {/* アドレスを変えても送り直しの待ちは消さない(待ちが無いと、上限の表示の有無で登録済みかどうかが分かるため) */}
            <button type="submit" className={styles.primary} disabled={busy || wait > 0}>
              確認コードを送信
            </button>
            <div className={styles.actions}>
              {wait > 0 ? <span className={styles.wait}>あと{wait}秒</span> : null}
              <button type="button" className={pageStyles.textLink} disabled={busy} onClick={() => { goToStep('password') }}>
                パスワードでログイン
              </button>
            </div>
          </form>
        ) : (
          <form className={styles.form} onSubmit={onSubmitCode}>
            <p className={styles.sentTo}>
              送信先:<span className={styles.email}>{email.trim()}</span>
            </p>
            <label className={styles.label} htmlFor="login-code">
              確認コード
            </label>
            <input
              ref={codeRef}
              id="login-code"
              className={styles.input}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={CODE_LENGTH}
              required
              value={code}
              onChange={(event) => {
                setCode(digitsOnly(event.target.value))
              }}
            />
            <button type="submit" className={styles.primary} disabled={busy || code.length !== CODE_LENGTH}>
              ログイン
            </button>
            <div className={styles.actions}>
              <button type="button" className={pageStyles.textLink} disabled={busy || wait > 0} onClick={() => void send()}>
                確認コードを再送信
              </button>
              {wait > 0 ? <span className={styles.wait}>あと{wait}秒</span> : null}
              <button type="button" className={pageStyles.textLink} disabled={busy} onClick={() => { goToStep('email') }}>
                メールアドレスを変更
              </button>
            </div>
          </form>
        )}
        <p className={styles.status} role="status" aria-live="polite">
          {message}
        </p>
      </div>
    </main>
  )
}
