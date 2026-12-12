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
      return '6桁が違うか、時間が過ぎています。認証アプリの今の数字を入れてください。'
    case 'weak-password':
      return 'このパスワードは使えません(短い・よく使われている・前と同じ、のどれか)。'
    case 'reauth-needed':
      return '変えるには、メールの予備で入り直してから、もう一度試してください。'
    case 'rate-limit':
      return '回数の上限に達しました。しばらく待ってから、もう一度試してください。'
    case 'network':
      return '通信に失敗しました。電波の状態を確かめて、もう一度試してください。'
    case 'invalid-credentials':
    case 'not-allowed':
    case 'unknown':
      return result.code === undefined ? 'できませんでした。' : `できませんでした(${result.code})。`
  }
}

export function LoginMethods({ auth }: { auth: AuthApi }) {
  const [factors, setFactors] = useState<TotpFactor[] | null>(null)
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const reload = useCallback(async () => {
    try {
      setFactors((await auth.listTotp()).filter((factor) => factor.verified))
    } catch {
      setNotice('認証アプリの一覧を読めませんでした。')
    }
  }, [auth])

  useEffect(() => {
    let alive = true
    auth.listTotp().then(
      (list) => {
        if (alive) setFactors(list.filter((factor) => factor.verified))
      },
      () => {
        if (alive) setNotice('認証アプリの一覧を読めませんでした。')
      },
    )
    return () => {
      alive = false
    }
  }, [auth])

  async function savePassword(event: FormEvent) {
    event.preventDefault()
    if (busy || password.length < PASSWORD_MIN_LENGTH) return
    setBusy(true)
    const result = await auth.setPassword(password)
    setBusy(false)
    setPassword('')
    setNotice(result.ok ? 'パスワードを決めました。次からはメールアドレスとパスワードで入れます。' : failureText(result))
  }

  async function startEnroll(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (busy || trimmed === '') return
    setBusy(true)
    try {
      setEnrollment(await auth.enrollTotp(trimmed))
      setCode('')
      setNotice('お使いの認証アプリに登録し(PC なら QR コードを読み取る、スマホなら認証アプリで開くか秘密の文字列を貼る)、出てきた6桁を入れて確定してください。')
    } catch {
      // 例外の文言(supabase-js の内部の文など)は出さない
      setNotice('認証アプリを追加できませんでした。しばらく待ってから、もう一度試してください。')
    }
    setBusy(false)
  }

  async function copySecret(secret: string) {
    try {
      await navigator.clipboard.writeText(secret)
      setNotice('秘密の文字列をコピーしました。認証アプリの手で入力する欄に貼り付けたら、ほかの文字をコピーして上書きしてください(コピーした秘密は、ほかの端末に渡ることがあります)。')
    } catch {
      setNotice('コピーできませんでした。秘密の文字列を長押しして選んでください。')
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
    setNotice('認証アプリを登録しました。次からはパスワードのあとに6桁を求めます。')
    await reload()
  }

  async function remove(factor: TotpFactor) {
    if (busy || !window.confirm(`認証アプリ「${factor.name}」を外します。外したアプリの6桁では入れなくなります。`)) return
    setBusy(true)
    const result = await auth.removeTotp(factor.id)
    setBusy(false)
    setNotice(result.ok ? `認証アプリ「${factor.name}」を外しました。` : failureText(result))
    if (result.ok) await reload()
  }

  const href = enrollment?.uri != null ? otpauthHref(enrollment.uri) : null

  return (
    <div className={styles.methods}>
      <form className={styles.form} onSubmit={(event) => void savePassword(event)}>
        <label className={styles.label} htmlFor="settings-password">
          パスワード({PASSWORD_MIN_LENGTH}文字以上。パスワードマネージャーで作る)
        </label>
        <input
          id="settings-password"
          className={styles.input}
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          value={password}
          onChange={(event) => {
            setPassword(event.target.value)
          }}
        />
        <button type="submit" className={styles.button} disabled={busy || password.length < PASSWORD_MIN_LENGTH}>
          パスワードを決める
        </button>
      </form>

      <h3 className={styles.subhead}>認証アプリ</h3>
      {factors === null ? null : factors.length === 0 ? (
        <p className={styles.text}>まだありません。登録すると、パスワードのあとに6桁を求めます。</p>
      ) : (
        <ul className={styles.factors} aria-label="登録済みの認証アプリ">
          {factors.map((factor) => (
            <li key={factor.id} className={styles.factor}>
              <span>{factor.name === '' ? '(名前なし)' : factor.name}</span>
              <button type="button" className={pageStyles.textLink} disabled={busy} onClick={() => void remove(factor)}>
                外す
              </button>
            </li>
          ))}
        </ul>
      )}

      {enrollment === null ? (
        <form className={styles.form} onSubmit={(event) => void startEnroll(event)}>
          <label className={styles.label} htmlFor="settings-totp-name">
            追加する認証アプリの名前(例:iPhone、PC)
          </label>
          <input
            id="settings-totp-name"
            className={styles.input}
            type="text"
            autoComplete="off"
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
              <figcaption className={styles.note}>PC でこの画面を開いたときは、スマホの認証アプリでこの QR コードを読み取ります</figcaption>
            </figure>
          ) : null}
          {href !== null ? (
            <>
              <a className={styles.button} href={href}>
                この端末の認証アプリで開く
              </a>
              <p className={styles.note}>
                どのアプリが開くかは端末の設定で決まります。使いたいアプリが開かないときは、下の秘密の文字列をコピーして貼ってください。
              </p>
            </>
          ) : null}
          <p className={styles.label}>手で登録するときの秘密の文字列(認証アプリの「手で入力」「セットアップキー」などの欄に貼る)</p>
          <code className={styles.secret}>{enrollment.secret}</code>
          <button type="button" className={styles.button} onClick={() => void copySecret(enrollment.secret)}>
            秘密の文字列をコピー
          </button>
          <label className={styles.label} htmlFor="settings-totp-code">
            認証アプリに出た6桁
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
            確定する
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
            やめる
          </button>
        </form>
      )}

      <p className={styles.status} aria-live="polite">
        {notice}
      </p>
      <p className={styles.note}>認証アプリは好きなものを使えます。2か所(スマホと PC など)に登録しておくと、片方を失くしても入れます。メールのコードは非常時の予備です。</p>
    </div>
  )
}
