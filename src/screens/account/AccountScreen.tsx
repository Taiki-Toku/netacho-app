// アカウント(詳細設計 9.3):ログイン中だけ。Supabase・GitHub のアカウント設定と同じく、区分の一覧(PC は左、スマホは上)と中身に分ける。
// 区分:Profile(メールアドレス、ログアウト、アカウントの保存と記録の削除)、Security(ログインとセキュリティ。パスワードの再設定・認証アプリの登録もこの区分)
import { useState, type MouseEvent } from 'react'
import { useFocusOnShow } from '../../lib/useFocusOnShow.ts'
import { hrefFor, settingsOrigin, type AccountPage } from '../../app/router.ts'
import type { Account } from '../../app/session.ts'
import { Icon } from '../../components/Icon.tsx'
import { countUserData, useUserState, useUserStore } from '../../data/userStore.ts'
import pageStyles from '../../components/page.module.css'
import { AuthenticatorScreen } from '../security/AuthenticatorScreen.tsx'
import { PasswordScreen } from '../security/PasswordScreen.tsx'
import { SecurityScreen } from '../security/SecurityScreen.tsx'
import securityStyles from '../security/security.module.css'
import styles from './AccountScreen.module.css'

const CONFIRM_TEXT = 'アカウントの保存と開いた記事の記録、この端末に残っている前の版の評価・メモをすべて削除します。元に戻せません。'

export function AccountScreen({ account, page }: { account: Account; page: AccountPage }) {
  // 「戻る」は、アカウントを開く前に見ていた画面へ(設定の「戻る」と同じ仕組み)
  const origin = settingsOrigin()
  const backHref = hrefFor(origin ?? { name: 'home' })

  function goBack(event: MouseEvent<HTMLAnchorElement>) {
    if (origin === null || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    window.history.back()
  }

  const section = page === 'profile' ? 'profile' : 'security'
  // 区分・下の段が変わるたびに、中の見出し(各画面の h1、tabIndex={-1})へフォーカスを移す
  const contentRef = useFocusOnShow<HTMLDivElement>(page)

  return (
    <div className={styles.layout}>
      <nav className={styles.nav} aria-label="アカウントの区分">
        <a className={styles.back} href={backHref} onClick={goBack}>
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
        </ul>
      </nav>
      <div className={styles.content} ref={contentRef}>
        {page === 'profile' ? <Profile account={account} /> : null}
        {page === 'security' ? <SecurityScreen auth={account.auth} /> : null}
        {page === 'password' ? <PasswordScreen auth={account.auth} email={account.email} /> : null}
        {page === 'authenticator' ? <AuthenticatorScreen auth={account.auth} /> : null}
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
            <div className={styles.row}>
              <dt>メールアドレス</dt>
              <dd>{account.email ?? '—'}</dd>
            </div>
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
