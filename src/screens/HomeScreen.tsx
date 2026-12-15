// トップ(ホーム):日付の導線(今日の日付とバックナンバーへのリンク。v3.9)→ トップ(画像 + 文章の大きな枠)→ 脆弱性ウォッチの帯 → ニュース一覧(全件、配信の順)(仕様 4 章 1)。
// 見出し「今日のニュース」は画面に出さず、読み上げ用の h1 としてだけ置く(日付は上のバー、件数は一覧の見出しの横にあるため)
import { useState } from 'react'
import { hrefFor } from '../app/router.ts'
import { ArticleRow } from '../components/ArticleRow.tsx'
import { EmptyState } from '../components/EmptyState.tsx'
import { SaveButton } from '../components/SaveButton.tsx'
import { Thumb, useThumb } from '../components/Thumb.tsx'
import { vulnName } from '../components/VulnCard.tsx'
import { FEED_DAYS } from '../data/backend.ts'
import { useRefreshData } from '../data/DataProvider.tsx'
import { formatNewCount } from '../data/feedSeen.ts'
import { bandProduct, countBySeverity, genreLabelMap, genreLabelOf, itemsOnDate, latestDate, latestVulnerability, vulnerabilities } from '../data/queries.ts'
import type { LoadedData } from '../data/source.ts'
import { itemSourceName } from '../data/sourceName.ts'
import type { FeedEntry, Item } from '../data/types.ts'
import { formatCvss, formatDateHeader, formatMonthDay, tokyoToday } from '../lib/format.ts'
import pageStyles from '../components/page.module.css'
import styles from './HomeScreen.module.css'

interface HomeScreenProps {
  data: LoadedData
  /** 登場アニメを付けるか(トップの最初の表示だけ true。App が決める) */
  intro: boolean
  /** 脆弱性の新着の件数(詳細設計 5.12.3)。帯に「新着 N」を出す。0 なら出さない */
  newVulnCount?: number
}

export function HomeScreen({ data, intro, newVulnCount = 0 }: HomeScreenProps) {
  const { items, genres, feed } = data
  const date = latestDate(items)
  const list = date === null ? [] : itemsOnDate(items, date)
  const labels = genreLabelMap(genres)
  const top = list[0]
  const today = tokyoToday(new Date())
  // 登場アニメは枠ごとに少しずらす(クラスが無ければ動かない)
  const step = (n: 1 | 2 | 3) => (intro ? styles[`intro${n}`] : undefined)

  return (
    <>
      {/* 日付の導線(design_spec v3.9 の 4-1):今日の日付(日本時間)と、バックナンバーへのリンクを1行で。上のバーの日付(配信日)とは別。
          トップの枠より上に置くため、番組の並び(h1 → 枠 → 帯 → 一覧)を持つ section の外の前に置く */}
      <nav className={styles.dateGuide} aria-label="日付">
        <span className={styles.dateGuideToday}>{formatDateHeader(today)}</span>
        <a className={`${pageStyles.textLink} ${styles.dateGuideLink}`} href={hrefFor({ name: 'archive', date: null })}>
          バックナンバー
        </a>
      </nav>
      <section aria-labelledby="home-title">
        <h1 id="home-title" className="visually-hidden" tabIndex={-1}>
          今日のニュース
        </h1>

        {top === undefined ? (
          <EmptyState title="今日のニュースはまだありません" text="配信が届くと、ここに並びます。" spaced />
        ) : (
          // key:トップの記事が替わったら、画像の読み込み失敗の記録を持ち越さない
          <Feature key={top.id} item={top} genreLabel={genreLabelOf(top, labels)} introClass={step(1)} />
        )}

        <div className={step(2)}>
          <VulnBand feed={feed} feedError={data.feedError} newCount={newVulnCount} />
        </div>

        {top !== undefined ? (
          <div className={step(3)}>
            <div className={`${pageStyles.sectionHead} ${styles.listHead}`}>
              <h2 className={pageStyles.sectionTitle}>ニュース一覧</h2>
              {/* 一覧が今日の配信でないとき(配信の前・止まった日)だけ、何日の配信かを添える。
                  今日の日付(上の行)と取り違えないため(2026-12-14 デザイン会議 C12) */}
              <span className={styles.listCaption}>
                {date !== null && date !== today ? <span>{formatMonthDay(date)}の配信</span> : null}
                <span>全{list.length}本</span>
              </span>
            </div>
            <ol className={pageStyles.list} aria-label="ニュース一覧">
              {list.map((item) => (
                <ArticleRow key={item.id} item={item} genreLabel={genreLabelOf(item, labels)} order={item.order} oneLineLead />
              ))}
            </ol>
          </div>
        ) : null}
        {data.source === 'fixtures' ? <p className={pageStyles.sampleNote}>表示しているのは、すべて見本用の架空データです。</p> : null}
      </section>
    </>
  )
}

interface FeatureProps {
  item: Item
  genreLabel: string
  /** 登場アニメのクラス(付けないときは undefined) */
  introClass: string | undefined
}

/**
 * トップの大きな枠。画像が無い・危ない・読み込みに失敗したときは、画像の場所を取らず、文章だけで全幅にする(仕様 5 章)。
 * 押せる範囲は、見出しのリンクの ::after で枠全体に広げる。保存ボタンはリンクの外に置き、その上に出す(仕様 7 章。記事の行と同じ作り)
 */
function Feature({ item, genreLabel, introClass }: FeatureProps) {
  // 元記事の画像が無い・読めないときは、代わりの絵を出さず文字のトップにする(2026-12-13 オーナー決定、デザイン会議 PR 88 の案D)
  const thumb = useThumb(item.imageUrl)
  return (
    <article
      className={[thumb.shown ? styles.feature : styles.featureTextOnly, introClass].filter(Boolean).join(' ')}
      aria-labelledby="feature-title"
    >
      <div className={styles.featureCopy}>
        {thumb.shown ? (
          <span className={pageStyles.label}>トップ</span>
        ) : (
          <div className={styles.featureKicker}>
            <span className={pageStyles.label}>今日のトップ</span>
            <FeatureMark />
          </div>
        )}
        <h2 id="feature-title" className={styles.featureTitle}>
          <a className={styles.featureLink} href={hrefFor({ name: 'item', id: item.id })}>
            {item.title !== '' ? item.title : '(見出しなし)'}
          </a>
        </h2>
        {item.lead !== '' ? <p className={styles.featureDesc}>{item.lead}</p> : null}
        <div className={styles.metaRow}>
          <span className={pageStyles.label}>{genreLabel}</span>
          <span>{itemSourceName(item, genreLabel)}</span>
          <span className={styles.metaSave}>
            <SaveButton id={item.id} />
          </span>
        </div>
      </div>
      {thumb.shown ? (
        <div className={styles.featureImage}>
          <Thumb thumb={thumb} eager />
        </div>
      ) : null}
    </article>
  )
}

/** 脆弱性ウォッチの帯の場所に出す、公式フィードの読み込みの失敗。ネタは読めているので、画面全体のエラーにはしない */
function FeedErrorBand({ detail }: { detail: string }) {
  const refresh = useRefreshData()
  // 押してから結果が出るまでは、二重に押せないようにし、読み込み中と分かる文にする
  const [busy, setBusy] = useState(false)
  const retry = () => {
    setBusy(true)
    void refresh().finally(() => setBusy(false))
  }
  return (
    <div className={pageStyles.emptyBand}>
      <div role="status">
        <strong className={pageStyles.emptyTitle}>公式情報を読み込めませんでした</strong>
        <p className={pageStyles.emptyText}>脆弱性ウォッチ:通信の状態を確かめて、もう一度読み込んでください。</p>
        <p className={pageStyles.caption}>{detail}</p>
      </div>
      <button type="button" className={pageStyles.retry} onClick={retry} disabled={busy}>
        {busy ? '読み込み中…' : 'もう一度読み込む'}
      </button>
    </div>
  )
}

/** 画像の無いトップの右上に置く、印(BrandMark と同じ形)の右上の断片。飾りなので読み上げない */
function FeatureMark() {
  return (
    <svg className={styles.featureMark} viewBox="100 0 90 90" aria-hidden="true" focusable="false">
      <polygon className={styles.featureMarkInk} points="4,4 70,4 186,112 186,146 122,146 4,40" />
      <polygon className={styles.featureMarkAccent} points="122,4 186,4 186,86 122,26" />
    </svg>
  )
}

/**
 * 脆弱性ウォッチの帯1本:1行目に Critical の件数(読む期間つき)、2行目に最新の CVE と CVSS と製品。0件でも帯は消さない。
 * CVSS は最新の1件の値なので、件数と離して大きく出さず、最新の行の中に置く(詳細設計 5.10.6)
 */
function VulnBand({ feed, feedError, newCount }: { feed: readonly FeedEntry[]; feedError: string | null; newCount: number }) {
  const vulns = vulnerabilities(feed)
  const latest = latestVulnerability(feed)
  // 公式フィードを読めなかったとき(feed は空)は、「まだありません」と取り違えないよう失敗と分かる文と、読み直しのボタンを出す
  if (feedError !== null) return <FeedErrorBand detail={feedError} />
  if (latest === null) {
    return <EmptyState title="公式情報はまだありません" text="脆弱性ウォッチ:配信が届くと、Critical の件数と最新の CVE をここに出します。" band />
  }
  const critical = countBySeverity(vulns).critical
  const product = bandProduct(latest)
  const cvss = formatCvss(latest.cvss)
  return (
    <a
      className={styles.band}
      href={hrefFor({ name: 'vuln', severity: 'all' })}
      // 見た目の文字はつながって読まれるため、区切りを入れた名前を付ける。
      // 語は見た目と同じ文字・同じ順にする(音声入力で見えている文字を言って押せるように。WCAG 2.5.3、axe の label-content-name-mismatch)
      aria-label={`脆弱性ウォッチ。${newCount > 0 ? `新着 ${formatNewCount(newCount)}。` : ''}${FEED_DAYS}日で Critical ${critical}件。最新 ${vulnName(latest)}、CVSS ${cvss}${product !== '' ? `、${product}` : ''}。一覧へ`}
    >
      <span className={styles.bandBody}>
        <strong className={styles.bandTitle}>
          脆弱性ウォッチ
          {newCount > 0 ? <span className={styles.bandNew}>新着 {formatNewCount(newCount)}</span> : null}
          <span className={styles.bandCount}>
            {FEED_DAYS}日で Critical {critical}件
          </span>
        </strong>
        <small className={styles.bandText}>
          {/* 間の {' '} は、読み上げと音声入力で語が区切れるようにするため(flex の中なので見た目は変わらない) */}
          <span className={styles.bandLatest}>最新</span>{' '}
          <span>{vulnName(latest)}</span>{' '}
          {/* 数字の色は深刻度の札と同じ(K-081、詳細設計 5.10)。深刻度が無いときは none */}
          <span className={styles.bandScore} data-sev={latest.severity === '' ? 'none' : latest.severity}>
            <span className={styles.bandScoreLabel}>CVSS</span> {cvss}
          </span>
          {product !== '' ? <>{' '}<span>{product}</span></> : null}
        </small>
      </span>
      <span className={styles.bandMore} aria-hidden="true">
        一覧へ
      </span>
    </a>
  )
}
