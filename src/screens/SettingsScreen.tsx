// 設定(仕様 4 章の 8):アカウント(ログアウト)、ログインとセキュリティ(ログイン中だけ。パスワードと二段階認証のページへの入口。詳細設計 9.3)、保存(件数、残っていれば前の版の評価・メモの件数、削除)、このアプリについて(版と最後に読み込んだ時刻)
// Supabase モード(ログインあり)では保存はアカウントにあり、ログアウトで端末のデータが消える(詳細設計 7.4)
import { useState, type MouseEvent, type ReactNode } from 'react'
import { hrefFor, settingsOrigin } from '../app/router.ts'
import { useAccount } from '../app/session.ts'
import { BrandMark } from '../components/BrandMark.tsx'
import { Icon } from '../components/Icon.tsx'
import { countUserData, useUserState, useUserStore } from '../data/userStore.ts'
import { formatLoadedAt } from '../lib/format.ts'
import pageStyles from '../components/page.module.css'
import styles from './SettingsScreen.module.css'

const CONFIRM_TEXT = 'この端末の NODAL のデータ(保存と、前の版の評価・メモ)をすべて削除します。元に戻せません。'
const CONFIRM_TEXT_ACCOUNT = 'アカウントの保存と開いた記事の記録、この端末に残っている前の版の評価・メモをすべて削除します。元に戻せません。'

interface PartProps {
  id: string
  eyebrow: string
  title: string
  badge?: string
  /** あれば見出しの行全体をそのページへのリンクにする(右に矢印) */
  href?: string
  children: ReactNode
}

/** 区分:英大文字の小見出し+番号、日本語の見出し、右に小さな札(あれば) */
function Part({ id, eyebrow, title, badge, href, children }: PartProps) {
  const head = (
    <>
      <div>
        <p className={styles.eyebrow}>{eyebrow}</p>
        <h2 id={id} className={styles.partTitle}>
          {title}
        </h2>
      </div>
      <span className={styles.partSide}>
        {badge !== undefined ? <span className={styles.badge}>{badge}</span> : null}
        {href !== undefined ? <Icon name="forward" /> : null}
      </span>
    </>
  )
  return (
    <section className={styles.part} aria-labelledby={id}>
      {href !== undefined ? (
        <a className={`${styles.partHead} ${styles.partHeadLink}`} href={href}>
          {head}
        </a>
      ) : (
        <div className={styles.partHead}>{head}</div>
      )}
      {children}
    </section>
  )
}

function Rows({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <dl className={styles.rows}>
      {rows.map((row) => (
        <div key={row.label} className={styles.row}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

interface SettingsScreenProps {
  /** ニュースの読み込みに成功した時刻 */
  loadedAt: Date
}

export function SettingsScreen({ loadedAt }: SettingsScreenProps) {
  const account = useAccount()
  const store = useUserStore()
  const counts = countUserData(useUserState())
  // 削除のあとの知らせ(aria-live の欄は最初から置き、文言だけを入れる。後から欄を足すと読み上げられないことがある)
  const [notice, setNotice] = useState('')

  const signedIn = account !== null

  function clearDeviceData() {
    if (!window.confirm(signedIn ? CONFIRM_TEXT_ACCOUNT : CONFIRM_TEXT)) return
    store.clear()
    setNotice(signedIn ? '保存と記録を削除しました' : 'この端末のデータを削除しました')
  }

  // 「戻る」は、設定を開く前に見ていた画面へ(ジャンルのタブ・絞り込み・開いていた詳細は URL に入っている)。
  // 前の画面が分かるときは履歴を1つ戻る(ブラウザーの戻ると同じ。履歴に積まないので、その後の「戻る」も自然に続く。
  // 一覧と詳細の読んでいた位置は useScrollMemory が戻す)。分からないとき(設定を直接開いた)はトップへ
  const origin = settingsOrigin()
  const backHref = hrefFor(origin ?? { name: 'home' })

  function goBack(event: MouseEvent<HTMLAnchorElement>) {
    // 新しいタブで開く操作(修飾キー・中ボタン)は、ふつうのリンクのまま
    if (origin === null || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    window.history.back()
  }

  return (
    <section aria-labelledby="settings-title">
      <a className={styles.back} href={backHref} onClick={goBack}>
        <Icon name="back" />
        戻る
      </a>
      <h1 id="settings-title" className={pageStyles.heading} tabIndex={-1}>
        設定
      </h1>
      <div className={styles.card}>
        <Part id="settings-account" eyebrow="ACCOUNT / 01" title="アカウント">
          {account === null ? (
            <p className={styles.text}>ログインしていません。見本のデータを表示しています。</p>
          ) : (
            <>
              <Rows rows={[{ label: 'メールアドレス', value: account.email ?? '—' }]} />
              <button type="button" className={pageStyles.textLink} onClick={account.signOut}>
                ログアウト
              </button>
            </>
          )}
        </Part>
        {account !== null ? (
          <Part id="settings-signin" eyebrow="SECURITY / 02" title="ログインとセキュリティ" badge="ACCOUNT" href={hrefFor({ name: 'settings', page: 'security' })}>
            <div className={styles.securityCards}>
              <a className={styles.securityCard} href={hrefFor({ name: 'settings', page: 'password' })}>
                <span className={styles.securityNumber}>01</span>
                <span className={styles.securityTitle}>パスワード</span>
                <span className={styles.securityText}>アカウントのパスワードを再設定します。</span>
                <span className={styles.securityAction}>
                  パスワードを再設定 <span aria-hidden="true">→</span>
                </span>
              </a>
              <a className={styles.securityCard} href={hrefFor({ name: 'settings', page: 'security' })}>
                <span className={styles.securityNumber}>02</span>
                <span className={styles.securityTitle}>二段階認証</span>
                <span className={styles.securityText}>認証アプリを登録して、ログインを保護します。</span>
                <span className={styles.securityAction}>
                  認証アプリを管理 <span aria-hidden="true">→</span>
                </span>
              </a>
            </div>
          </Part>
        ) : null}
        <Part
          id="settings-device"
          eyebrow={signedIn ? 'SAVED / 03' : 'THIS DEVICE / 02'}
          title={signedIn ? '保存' : 'この端末のデータ'}
          badge={signedIn ? 'ACCOUNT' : 'DEVICE ONLY'}
        >
          {/* 前の版で付けた評価・メモは画面では使わないが、メモには会社の情報が入りうるため、残っているときだけ件数を出し、
              下の「すべて削除」で消せることが分かるようにする(詳細設計 5.7.1、REQ-F-17) */}
          <Rows
            rows={[
              { label: '保存', value: `${counts.saved}件` },
              ...(counts.legacyFeedback > 0
                ? [
                    {
                      label: '前の版の評価・メモ',
                      value: signedIn ? `${counts.legacyFeedback}件。この端末だけに残り、ログアウトで消えます` : `${counts.legacyFeedback}件。今は使っていません`,
                    },
                  ]
                : []),
            ]}
          />
          <button type="button" className={styles.danger} onClick={clearDeviceData}>
            {signedIn ? '保存と記録をすべて削除' : 'この端末の NODAL データをすべて削除'}
          </button>
          <p className={styles.status} aria-live="polite">
            {notice}
          </p>
          <p className={styles.note}>
            {signedIn ? '保存はアカウントに残り、ほかの端末でも見られます。ログアウトすると、この端末に残した記録は消えます。' : 'このデータは、この端末にだけあります。'}
          </p>
        </Part>
        <Part id="settings-about" eyebrow={signedIn ? 'ABOUT / 04' : 'ABOUT / 03'} title="このアプリについて">
          <div className={styles.brand}>
            <BrandMark />
            <span className={styles.brandName}>NODAL</span>
            <span className={styles.tagline}>Clarity in the Network.</span>
          </div>
          <p className={styles.text}>毎朝の AI のニュースと公式情報を読むためのアプリです。</p>
          <Rows
            rows={[
              { label: '版', value: `${__APP_VERSION__}(${__APP_COMMIT__})` },
              { label: '最後に読み込んだ時刻', value: formatLoadedAt(loadedAt) },
            ]}
          />
        </Part>
      </div>
    </section>
  )
}
