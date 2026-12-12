// 使い方(#/help):招待された人が、使い始めてから迷わないための短いヘルプ。右上のアカウントのメニューの Help から開く。
// 文言はすべてこのファイルの定数(外から来たデータは使わない)。見た目は設定の画面と同じ「カード1枚を区分で区切る」形
import type { MouseEvent, ReactNode } from 'react'
import { hrefFor, settingsOrigin } from '../app/router.ts'
import { Icon } from '../components/Icon.tsx'
import { FEED_DAYS } from '../data/backend.ts'
import { useFocusOnShow } from '../lib/useFocusOnShow.ts'
import pageStyles from '../components/page.module.css'
import styles from './HelpScreen.module.css'

interface Term {
  term: string
  text: string
}

const HOME_SCREEN_STEPS: { platform: string; steps: string[] }[] = [
  {
    platform: 'iPhone',
    steps: [
      'Safari で NODAL を開き、共有のボタンを押します。見当たらないときは「…」のメニューから開きます',
      'メニューを下へ送り、「ホーム画面に追加」を選びます',
      '右上の「追加」を押すと、ホーム画面に NODAL のアイコンが並びます',
    ],
  },
  {
    platform: 'Android',
    steps: [
      'Chrome で NODAL を開き、右上のメニューのボタンを押します',
      '「ホーム画面に追加」か「アプリをインストール」を選びます',
      '「追加」か「インストール」を押すと、ホーム画面に NODAL のアイコンが並びます',
    ],
  },
]

const SCREENS: Term[] = [
  { term: 'ホーム', text: '今日のトップと、その日のニュースが配信の順に並びます。毎朝新しくなります。' },
  {
    term: '脆弱性ウォッチ',
    text: `ホームの帯に、直近${String(FEED_DAYS)}日の Critical の件数と最新の CVE が出ます。押すと脆弱性の一覧が開きます。`,
  },
  { term: '公式情報', text: '各社の公式の発表が並びます。前に見たあとに増えたものには「新着」が付きます。PC では左の列の「公式のお知らせ」です。' },
  { term: '脆弱性', text: 'CVE の一覧です。上の深刻度で絞り込めます。' },
  { term: '保存', text: '記事の「保存する」で残した記事が並びます。ほかの端末でも同じものが見られます。' },
  { term: '読み込み直す', text: '一覧を下に引いて離すと、最新の内容を読み込みます。' },
]

const MENU: Term[] = [
  { term: 'Account', text: '表示名の変更、パスワードの再設定、認証アプリの追加ができます。' },
  { term: 'About', text: 'アプリの版と、最後に読み込んだ時刻が分かります。' },
  { term: 'Help', text: 'このページです。' },
  { term: 'Weekly digest', text: '1週間のニュースのまとめです。' },
  { term: 'Sign out', text: 'ログアウトします。この端末に残した記録は消えます。保存した記事はアカウントに残ります。' },
]

export function HelpScreen() {
  const headingRef = useFocusOnShow<HTMLHeadingElement>('help')

  // 「戻る」は設定の画面と同じ:開く前の画面が分かるときは履歴を1つ戻り、分からないときはトップへ
  const origin = settingsOrigin()
  const backHref = hrefFor(origin ?? { name: 'home' })

  function goBack(event: MouseEvent<HTMLAnchorElement>) {
    if (origin === null || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    window.history.back()
  }

  return (
    <section aria-labelledby="help-title">
      <a className={styles.back} href={backHref} onClick={goBack}>
        <Icon name="back" />
        戻る
      </a>
      <h1 id="help-title" className={pageStyles.heading} tabIndex={-1} ref={headingRef}>
        使い方
      </h1>
      <div className={styles.card}>
        <Part id="help-home-screen" title="ホーム画面に追加">
          <p className={styles.text}>アイコンから開けるようにしておくと、毎朝すぐに読めます。</p>
          {HOME_SCREEN_STEPS.map((group) => (
            <div key={group.platform} className={styles.group}>
              <h3 className={styles.groupTitle}>{group.platform}</h3>
              <ol className={styles.steps}>
                {group.steps.map((step, index) => (
                  <li key={step} className={styles.step}>
                    <span className={styles.number} aria-hidden="true">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </Part>
        <Part id="help-screens" title="画面の見方">
          <p className={styles.text}>スマートフォンでは下のボタンで、ホーム・公式情報・脆弱性・保存を切り替えます。PC では左の列から選びます。</p>
          <Terms items={SCREENS} />
        </Part>
        <Part id="help-menu" title="右上のアカウントのメニュー">
          <Terms items={MENU} />
        </Part>
        <Part id="help-sign-in" title="ログイン">
          <p className={styles.text}>パスワードを入れたあと、認証アプリに出ている6桁のコードを入れます。</p>
          <p className={styles.text}>スマートフォンと PC など2台に認証アプリを登録しておくと、片方をなくしてもログインできます。追加は Account の「ログインとセキュリティ」からできます。</p>
        </Part>
        <Part id="help-data" title="データについて">
          <p className={styles.text}>保存した記事と開いた記事の記録は、アプリの運営者が管理するデータベースに置かれ、運営者も見ることができます。</p>
        </Part>
        <Part id="help-contact" title="困ったとき">
          <p className={styles.text}>招待してくれた人に連絡してください。画面にエラーコードが出ているときは、そのコードも伝えてください。</p>
          <p className={styles.text}>認証アプリを入れた端末をなくしてログインできないときも、同じく連絡してください。</p>
        </Part>
      </div>
    </section>
  )
}

function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className={styles.part} aria-labelledby={id}>
      <h2 id={id} className={styles.partTitle}>
        {title}
      </h2>
      {children}
    </section>
  )
}

function Terms({ items }: { items: Term[] }) {
  return (
    <dl className={styles.terms}>
      {items.map((item) => (
        <div key={item.term} className={styles.termRow}>
          <dt>{item.term}</dt>
          <dd>{item.text}</dd>
        </div>
      ))}
    </dl>
  )
}
