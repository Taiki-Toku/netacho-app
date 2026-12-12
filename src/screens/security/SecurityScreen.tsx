// ログインとセキュリティ(詳細設計 9.3):パスワードの再設定と二段階認証(認証アプリ)の入口。登録済みの認証アプリはここで削除できる
import { useCallback, useEffect, useState } from 'react'
import { hrefFor } from '../../app/router.ts'
import type { AuthApi, TotpFactor } from '../../data/backend.ts'
import { Icon } from '../../components/Icon.tsx'
import pageStyles from '../../components/page.module.css'
import { failureText } from './securityText.ts'
import styles from './security.module.css'

export function SecurityScreen({ auth }: { auth: AuthApi }) {
  const [factors, setFactors] = useState<TotpFactor[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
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

  async function remove(factor: TotpFactor) {
    const label = factor.name === '' ? '名前なし' : factor.name
    if (busy || !window.confirm(`「${label}」を削除しますか?このアプリのコードではログインできなくなります。`)) return
    setBusy(true)
    const result = await auth.removeTotp(factor.id)
    setBusy(false)
    setNotice(result.ok ? `「${label}」を削除しました。` : failureText(result))
    if (result.ok) await load()
  }

  const registered = factors !== null && factors.length > 0

  return (
    <section aria-labelledby="security-title">
      <a className={styles.back} href={hrefFor({ name: 'settings' })}>
        <Icon name="back" />
        設定に戻る
      </a>
      <p className={styles.kicker}>ACCOUNT / SECURITY</p>
      <h1 id="security-title" className={pageStyles.heading} tabIndex={-1}>
        ログインとセキュリティ
      </h1>
      <p className={styles.lead}>アカウントへのアクセスを管理します。</p>

      <div className={styles.sections}>
        <section className={styles.section} aria-labelledby="security-password">
          <p className={styles.eyebrow}>PASSWORD / 01</p>
          <h2 id="security-password" className={styles.title}>
            パスワード
          </h2>
          <p className={styles.text}>定期的な変更や、使い回しを避けることでアカウントを保護できます。</p>
          <a className={styles.primary} href={hrefFor({ name: 'settings', page: 'password' })}>
            パスワードを再設定
            <span aria-hidden="true">→</span>
          </a>
        </section>

        <section className={styles.section} aria-labelledby="security-2fa">
          <div className={styles.sectionHead}>
            <div>
              <p className={styles.eyebrow}>TWO-STEP VERIFICATION / 02</p>
              <h2 id="security-2fa" className={styles.title}>
                二段階認証
              </h2>
            </div>
            {factors === null ? null : <span className={styles.badge}>{registered ? '登録済み' : '未登録'}</span>}
          </div>
          <p className={styles.text}>認証アプリの確認コードを使って、本人確認を追加します。</p>
          {registered ? (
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
          ) : null}
          <a className={styles.primary} href={hrefFor({ name: 'settings', page: 'authenticator' })}>
            {registered ? '認証アプリを追加' : '認証アプリを登録'}
            <span aria-hidden="true">→</span>
          </a>
          {registered ? <p className={styles.hint}>スマホと PC など2台に登録しておくと、片方をなくしてもログインできます。</p> : null}
        </section>
      </div>
      <p className={styles.status} aria-live="polite">
        {notice}
      </p>
    </section>
  )
}
