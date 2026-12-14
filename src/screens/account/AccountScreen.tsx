// アカウント(詳細設計 9.3):ログイン中だけ。Supabase・GitHub のアカウント設定と同じく、区分の一覧(PC は左、スマホは上)と中身に分ける。
// 区分:Profile(メールアドレス、ログアウト、アカウントの保存と記録の削除)、Security(ログインとセキュリティ。パスワードの再設定・認証アプリの登録もこの区分)
import { useId, useRef, useState, type FormEvent } from 'react'
import { DISPLAY_NAME_MAX, normalizeDisplayName } from '../../data/displayName.ts'
import { useFocusOnShow } from '../../lib/useFocusOnShow.ts'
import { accountNameOf } from '../../lib/loginId.ts'
import { hrefFor, type AccountPage } from '../../app/router.ts'
import { settingsBack } from '../../app/settingsBack.ts'
import type { Account } from '../../app/session.ts'
import { Icon } from '../../components/Icon.tsx'
import { countUserData, useUserState, useUserStore } from '../../data/userStore.ts'
import pageStyles from '../../components/page.module.css'
import { AuthenticatorScreen } from '../security/AuthenticatorScreen.tsx'
import { PasswordScreen } from '../security/PasswordScreen.tsx'
import { SecurityScreen } from '../security/SecurityScreen.tsx'
import { InvitesScreen } from './InvitesScreen.tsx'
import securityStyles from '../security/security.module.css'
import styles from './AccountScreen.module.css'

const CONFIRM_TEXT = 'アカウントの保存と開いた記事の記録、この端末に残っている前の版の評価・メモをすべて削除します。元に戻せません。'

export function AccountScreen({ account, page }: { account: Account; page: AccountPage }) {
  // 「戻る」は、アカウントを開く前に見ていた画面へ(設定の「戻る」と同じ仕組み)
  const back = settingsBack()

  const section = page === 'profile' ? 'profile' : page === 'invites' ? 'invites' : 'security'
  // 区分・下の段が変わるたびに、中の見出し(各画面の h1、tabIndex={-1})へフォーカスを移す
  const contentRef = useFocusOnShow<HTMLDivElement>(page)
  // 下の段(パスワードの再設定・認証アプリの登録)は、スマホでは上の「戻る」とタブを出さず、中の「‹ ログインとセキュリティ」だけにする
  // (iPhone の設定・Google アカウントと同じく、親へ戻る道を1つにする。PC の左の列は区分の移動としてそのまま。docs/design-review/2026-12-14-back-link.md)
  const subPage = page === 'password' || page === 'authenticator'

  return (
    <div className={subPage ? `${styles.layout} ${styles.subPage}` : styles.layout}>
      <nav className={styles.nav} aria-label="アカウントの区分">
        <a className={styles.back} href={back.href} onClick={back.onClick}>
          <Icon name="back" />
          戻る
        </a>
        <p className={styles.navLabel}>ACCOUNT</p>
        <ul className={styles.navList}>
          <li>
            <a className={styles.navItem} href={hrefFor({ name: 'account', page: 'profile' })} aria-current={section === 'profile' ? 'page' : undefined}>
              Profile
            </a>
          </li>
          <li>
            <a className={styles.navItem} href={hrefFor({ name: 'account', page: 'security' })} aria-current={section === 'security' ? 'page' : undefined}>
              Security
            </a>
          </li>
          {account.invites === null ? null : (
            <li>
              <a className={styles.navItem} href={hrefFor({ name: 'account', page: 'invites' })} aria-current={section === 'invites' ? 'page' : undefined}>
                Invites
              </a>
            </li>
          )}
        </ul>
      </nav>
      <div className={styles.content} ref={contentRef}>
        {page === 'profile' ? <Profile account={account} /> : null}
        {page === 'security' ? <SecurityScreen auth={account.auth} /> : null}
        {page === 'password' ? <PasswordScreen auth={account.auth} email={account.email} /> : null}
        {page === 'authenticator' ? <AuthenticatorScreen auth={account.auth} /> : null}
        {page === 'invites' ? (account.invites === null ? <Profile account={account} /> : <InvitesScreen invites={account.invites} />) : null}
      </div>
    </div>
  )
}

function Profile({ account }: { account: Account }) {
  const store = useUserStore()
  const counts = countUserData(useUserState())
  const [notice, setNotice] = useState('')

  function clearData() {
    if (!window.confirm(CONFIRM_TEXT)) return
    store.clear()
    setNotice('保存と記録を削除しました')
  }

  return (
    <section aria-labelledby="profile-title">
      <h1 id="profile-title" className={pageStyles.heading} tabIndex={-1}>
        プロフィール
      </h1>
      <p className={securityStyles.lead}>ログインに使っているアカウントの情報です。</p>

      <div className={securityStyles.sections}>
        <section className={securityStyles.section} aria-labelledby="profile-account">
          <h2 id="profile-account" className={securityStyles.title}>
            アカウント
          </h2>
          <dl className={styles.rows}>
            <DisplayNameRow account={account} onNotice={setNotice} />
            {/* 招待で入った人は内部のメールアドレスを出さず、アカウント名を出す */}
            {accountNameOf(account.email) === null ? (
              <div className={styles.row}>
                <dt>メールアドレス</dt>
                <dd>{account.email ?? '—'}</dd>
              </div>
            ) : (
              <div className={styles.row}>
                <dt>アカウント名</dt>
                <dd>{accountNameOf(account.email)}</dd>
              </div>
            )}
          </dl>
          <button type="button" className={securityStyles.secondary} onClick={account.signOut}>
            ログアウト
          </button>
        </section>

        <section className={securityStyles.section} aria-labelledby="profile-data">
          <h2 id="profile-data" className={securityStyles.title}>
            保存と記録
          </h2>
          {/* 前の版で付けた評価・メモはメモに会社の情報が入りうるため、残っているときだけ件数を出す(詳細設計 5.7.1、REQ-F-17) */}
          <dl className={styles.rows}>
            <div className={styles.row}>
              <dt>保存</dt>
              <dd>{counts.saved}件</dd>
            </div>
            {counts.legacyFeedback > 0 ? (
              <div className={styles.row}>
                <dt>前の版の評価・メモ</dt>
                <dd>{counts.legacyFeedback}件。この端末だけに残り、ログアウトで消えます</dd>
              </div>
            ) : null}
          </dl>
          <p className={securityStyles.text}>保存はアカウントに残り、ほかの端末でも見られます。ログアウトすると、この端末に残した記録は消えます。</p>
          <p className={securityStyles.text}>保存と開いた記事の記録を削除します。アカウントは削除しません。</p>
          <button type="button" className={styles.danger} onClick={clearData}>
            保存と記録をすべて削除
          </button>
          <p className={securityStyles.status} aria-live="polite">
            {notice}
          </p>
        </section>
      </div>
    </section>
  )
}

/**
 * 表示名の行(論点7)。見るときは「表示名 / 値 / 変更」、変えるときは同じ行の中に入力欄と「保存」「キャンセル」。
 * 空で保存すると未設定に戻す。保存した値は watchSession の知らせで届き、メニューにも出る。
 * 結果の知らせは、Profile の常設の aria-live の欄(onNotice)に出す(行と一緒に作り直される欄では読み上げられないことがあるため)
 */
function DisplayNameRow({ account, onNotice }: { account: Account; onNotice: (text: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inputId = useId()
  const editRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  function start() {
    setValue(account.displayName ?? '')
    setError('')
    onNotice('')
    setEditing(true)
    // 「変更」を押したら入力欄へ(押した人の操作の続きなので、フォーカスを移してよい)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  function cancel() {
    setEditing(false)
    setError('')
    // 「変更」のボタンへフォーカスを戻す(入力欄が消えて、フォーカスが行方不明にならないように)
    requestAnimationFrame(() => editRef.current?.focus())
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = value.trim()
    if ([...trimmed].length > DISPLAY_NAME_MAX) {
      setError(`${DISPLAY_NAME_MAX}文字以内で入力してください`)
      return
    }
    setBusy(true)
    const result = await account.auth.setDisplayName(normalizeDisplayName(trimmed))
    setBusy(false)
    if (!result.ok) {
      setError('保存できませんでした。時間をおいてもう一度お試しください')
      return
    }
    setEditing(false)
    onNotice(trimmed === '' ? '表示名を削除しました' : '表示名を保存しました')
    requestAnimationFrame(() => editRef.current?.focus())
  }

  if (editing) {
    return (
      <div className={styles.editRow}>
        <dt>
          <label htmlFor={inputId}>表示名</label>
        </dt>
        <dd>
          <form onSubmit={(event) => void save(event)} noValidate>
            <input
              ref={inputRef}
              id={inputId}
              className={securityStyles.input}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              maxLength={DISPLAY_NAME_MAX * 2}
              autoComplete="nickname"
              aria-invalid={error !== '' ? true : undefined}
              aria-describedby={`${inputId}-hint`}
            />
            <p id={`${inputId}-hint`} className={error !== '' ? securityStyles.error : securityStyles.hint} role={error !== '' ? 'alert' : undefined}>
              {error !== '' ? error : `メニューに出る名前です。${DISPLAY_NAME_MAX}文字まで。空にすると削除します。`}
            </p>
            <div className={securityStyles.actions}>
              <button type="button" className={securityStyles.secondary} onClick={cancel} disabled={busy}>
                キャンセル
              </button>
              <button type="submit" className={securityStyles.primary} disabled={busy}>
                保存
              </button>
            </div>
          </form>
        </dd>
      </div>
    )
  }

  return (
    <div className={styles.row}>
      <dt>表示名</dt>
      <dd className={styles.valueWithAction}>
        <span className={account.displayName === null ? styles.unset : undefined}>{account.displayName ?? '未設定'}</span>
        <button ref={editRef} type="button" className={styles.inlineAction} onClick={start} aria-label="表示名を変更">
          変更
        </button>
      </dd>
    </div>
  )
}
