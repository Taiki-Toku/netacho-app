// 認証アプリを登録(詳細設計 9.3):開いたら登録を始め、QR コードとセットアップキーを出す。6桁のコードで確認すると登録が終わる。
// 利用者が好きな認証アプリを使う(特定のアプリに寄せない)。otpauth のリンクは出さない(iPhone ではパスワードアプリが開くため)。
// セットアップキーは登録の途中だけ画面に出し、確認したら手放す
// iPhone のパスワードアプリは新規パスワードの画面にキーの欄が無いため、保存済みの項目から入れる手順を畳んで添える
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { hrefFor } from '../../app/router.ts'
import type { AuthApi, TotpEnrollment } from '../../data/backend.ts'
import { Icon } from '../../components/Icon.tsx'
import pageStyles from '../../components/page.module.css'
import { CODE_LENGTH, digitsOnly, failureText, groupKey } from './securityText.ts'
import styles from './security.module.css'

/** 認証アプリの名前(Supabase では利用者ごとに重ならない名前が要る)。登録した日時で付ける */
export function factorName(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `認証アプリ ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
}

interface AuthenticatorScreenProps {
  auth: AuthApi
  now?: () => Date
  /**
   * true:招待で入った人の最初の登録(済むまでニュースを読めない)。戻る・キャンセルを出さず、済んだら onDone を呼ぶ
   * (docs/design-review/2026-12-13-invite.md)
   */
  required?: boolean
  onDone?: () => void
}

export function AuthenticatorScreen({ auth, now = () => new Date(), required = false, onDone }: AuthenticatorScreenProps) {
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(true)
  // コピーの結果はボタンの文字でも知らせる(下の知らせの欄は、スマホでは画面の外になりやすいため)
  const [copied, setCopied] = useState(false)
  const keyRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => {
      setCopied(false)
    }, 3000)
    return () => {
      window.clearTimeout(timer)
    }
  }, [copied])
  const [done, setDone] = useState(false)
  const [notice, setNotice] = useState('')
  // 開発時の StrictMode で effect が2回走っても、登録を2回始めない
  const started = useRef(false)
  const securityHref = hrefFor({ name: 'account', page: 'security' })

  useEffect(() => {
    if (started.current) return
    started.current = true
    auth.enrollTotp(factorName(now())).then(
      (value) => {
        setEnrollment(value)
        setBusy(false)
      },
      () => {
        // 例外の文言(supabase-js の内部の文など)は出さない
        setNotice('登録を始められませんでした。しばらく待ってから、もう一度お試しください。')
        setBusy(false)
      },
    )
  }, [auth, now])

  async function copyKey(secret: string) {
    try {
      // clipboard の無い環境(http で開いた・古いブラウザ)でも例外にして、下の選択に回す
      if (typeof navigator.clipboard?.writeText !== 'function') throw new Error('no clipboard')
      await navigator.clipboard.writeText(secret)
      setCopied(true)
      // コピーした秘密は、ユニバーサルクリップボードでほかの端末に渡ることがあるため、上書きを勧める
      setNotice('セットアップキーをコピーしました。認証アプリに貼り付けたあと、別の文字をコピーしてクリップボードから消してください。')
    } catch {
      setCopied(false)
      // コピーできないときは、キーの文字を選んだ状態にして、端末のコピーを使えるようにする
      const key = keyRef.current
      const selection = window.getSelection()
      if (key !== null && selection !== null) selection.selectAllChildren(key)
      setNotice('コピーできませんでした。選択したセットアップキーを、端末のメニューからコピーしてください。')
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
    setDone(true)
    setNotice('')
    onDone?.()
  }

  return (
    <section aria-labelledby="authenticator-title">
      {required ? null : (
        <a className={styles.back} href={securityHref} aria-label="ログインとセキュリティに戻る">
          <Icon name="back" />
          ログインとセキュリティ
        </a>
      )}
      <h1 id="authenticator-title" className={pageStyles.heading} tabIndex={-1}>
        認証アプリを登録
      </h1>
      <p className={styles.lead}>
        {required ? 'ニュースを読む前に、認証アプリを登録してください。次回から、ログインのときにパスワードのあとで確認コードを入力します。' : '認証アプリを使って、ログイン時の本人確認を追加します。'}
      </p>

      {done ? (
        <div className={styles.card}>
          <p className={styles.connectTitle}>認証アプリを登録しました。</p>
          <p className={styles.text}>次回から、ログインのときにパスワードのあとで確認コードを入力します。</p>
          <a className={styles.primary} href={securityHref}>
            ログインとセキュリティに戻る
          </a>
        </div>
      ) : (
        <form className={styles.card} onSubmit={(event) => void confirm(event)}>
          <p className={styles.cardLabel}>01 / CONNECT YOUR APP</p>
          {enrollment === null ? (
            <p className={styles.text}>{busy ? '準備しています…' : ''}</p>
          ) : (
            <div className={styles.connect}>
              {enrollment.qr !== null ? (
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
              ) : (
                <p className={styles.text}>QR コードを表示できませんでした。セットアップキーを手入力してください。</p>
              )}
              <div>
                <p className={styles.connectTitle}>アプリで QR コードを読み取る</p>
                <p className={styles.text}>認証アプリの「アカウントを追加」から読み取ります。読み取れない場合はセットアップキーを手入力します。</p>
                <p className={styles.keyLabel}>セットアップキー</p>
                <code ref={keyRef} className={styles.key}>{groupKey(enrollment.secret)}</code>
                <div>
                  <button type="button" className={`${styles.secondary} ${styles.copy}`} onClick={() => void copyKey(enrollment.secret)}>
                    {copied ? 'コピーしました' : 'キーをコピー'}
                  </button>
                </div>
                {/* iPhone のパスワードアプリは、新規パスワードの画面ではキーを入れられない。保存済みの項目の「確認コードを設定」から入れる */}
                <details className={styles.howto}>
                  <summary className={styles.howtoSummary}>
                    <Icon name="forward" className={styles.howtoIcon} />
                    iPhone のパスワードアプリで登録する
                  </summary>
                  <ol className={styles.howtoSteps}>
                    <li>上の「キーをコピー」を押します。</li>
                    <li>パスワードアプリで、このアプリのパスワードを保存した項目を開きます。無い場合は、先に新規パスワードとして保存します。</li>
                    <li>「確認コードを設定」を押し、キーを入力する方を選んで貼り付けます。</li>
                    <li>表示された6桁のコードを、下の欄に入力します。</li>
                  </ol>
                </details>
              </div>
            </div>
          )}
          <hr className={styles.divider} />
          <p className={styles.cardLabel}>02 / VERIFY</p>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="authenticator-code">
              アプリに表示された6桁のコード
            </label>
            <input
              id="authenticator-code"
              className={styles.input}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={CODE_LENGTH}
              placeholder="000000"
              value={code}
              onChange={(event) => {
                setCode(digitsOnly(event.target.value))
              }}
            />
          </div>
          <div className={styles.actions}>
            {required ? null : (
              <a className={styles.secondary} href={securityHref}>
                キャンセル
              </a>
            )}
            <button type="submit" className={styles.primary} disabled={busy || enrollment === null || code.length !== CODE_LENGTH}>
              登録を確認
            </button>
          </div>
          <p className={styles.status} aria-live="polite">
            {notice}
          </p>
        </form>
      )}
    </section>
  )
}
