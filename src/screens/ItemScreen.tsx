// ネタの詳細(仕様 4 章 5、詳細設計 5.5.3・5.7):ジャンル名、見出し、出典と日付、保存ボタン、
// 画像(元記事の画像があるときだけ)、リード、要点、
// 本文(points と summary の両方があるとき)、AI がまとめたことの注記、元記事の抜粋、出典と元記事へのリンク、このニュースについて、前後のニュース。
// 上のバーの下端に読了バー。「試してみる/確かめること」「気をつけること」、扱い・取り組み・評価・メモは出さない(データは消さず、画面で使わないだけ)。
// 「このニュースについて」にはコーナー・情報の確かさ・カテゴリ・タグを出す。前後の移動はボタンと左右スワイプ
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { hrefFor, navigate, type ItemFrom, type Route } from '../app/router.ts'
import { Icon } from '../components/Icon.tsx'
import { ReadingProgress } from '../components/ReadingProgress.tsx'
import { SaveButton } from '../components/SaveButton.tsx'
import { SourceLink } from '../components/SourceLink.tsx'
import { Thumb, useThumb } from '../components/Thumb.tsx'
import { findItem, genreLabelMap, genreLabelOf, latestDate, neighbors } from '../data/queries.ts'
import type { LoadedData } from '../data/source.ts'
import { itemSourceName } from '../data/sourceName.ts'
import type { Item } from '../data/types.ts'
import { useRecordOpen } from '../data/openRecorder.ts'
import { useUserState } from '../data/userStore.ts'
import { formatPublishedDate } from '../lib/format.ts'
import { useSwipe } from '../lib/useSwipe.ts'
import pageStyles from '../components/page.module.css'
import styles from './ItemScreen.module.css'

interface ItemScreenProps {
  data: LoadedData
  id: string
  /** どの一覧から開いたか(URL の ?from=)。前後のニュースと戻り先をその一覧で決める */
  from?: ItemFrom
}

/**
 * 戻り先:ジャンルから開いたらそのジャンル、保存から開いたら保存、バックナンバーから開いたらその日のバックナンバー、さがすから開いたらその検索結果。
 * 無ければ今朝のネタはトップ、前の日のネタはそのジャンル
 */
function backRoute(items: readonly Item[], item: Item, from: ItemFrom | undefined): Route {
  if (from?.kind === 'genre') return { name: 'genre', id: from.id, kind: 'all' }
  if (from?.kind === 'saved') return { name: 'saved' }
  if (from?.kind === 'search') return { name: 'search', q: from.q }
  // 記事の配信日と from の日付が違うときは、前後(neighbors)と同じく from なしの戻り先にそろえる
  if (from?.kind === 'archive' && item.date === from.date) return { name: 'archive', date: from.date }
  return item.date === latestDate(items) || item.genre === null ? { name: 'home' } : { name: 'genre', id: item.genre, kind: 'all' }
}

export function ItemScreen({ data, id, from }: ItemScreenProps) {
  const { items, genres } = data
  const saved = useUserState().saved
  // 保存の一覧から開いたときの前後は、開いた時点の保存の並び(控え)で決める。
  // この画面で保存を外しても、前後と「n / 全体」が変わらないようにする(保存の一覧に戻ると、今の保存で並ぶ)
  const [savedSnapshot, setSavedSnapshot] = useState(saved)
  // 控えに無い記事を保存から開いたとき(右の列の保存から移った、保存の読み込みが後から届いたなど)は、今の保存で控えを取り直す
  if (from?.kind === 'saved' && !savedSnapshot.includes(id) && saved.includes(id)) setSavedSnapshot(saved)
  const item = findItem(items, id)
  if (item === null) {
    return (
      <section className={styles.detail} aria-labelledby="item-title">
        <h1 id="item-title" className={pageStyles.heading} tabIndex={-1}>
          このニュースは見つかりません
        </h1>
        <p className={pageStyles.subtitle}>削除されたか、アドレスが違うようです。</p>
        <a className={styles.back} href={hrefFor({ name: 'home' })}>
          <Icon name="back" />
          今日のニュースへ
        </a>
      </section>
    )
  }

  const genreLabel = genreLabelOf(item, genreLabelMap(genres))

  return (
    <ItemView
      key={item.id}
      item={item}
      genreLabel={genreLabel}
      back={backRoute(items, item, from)}
      nav={neighbors(items, item, from, savedSnapshot, genres)}
      from={from}
    />
  )
}

interface ItemViewProps {
  item: Item
  genreLabel: string
  back: Route
  nav: ReturnType<typeof neighbors>
  /** 前後のリンク・スワイプの移り先にも同じ from を付ける(移っても同じ一覧の中で進む) */
  from: ItemFrom | undefined
}

function ItemView({ item, genreLabel, back, nav, from }: ItemViewProps) {
  const routeOf = (target: Item): Route => ({ name: 'item', id: target.id, from })
  const titleRef = useRef<HTMLHeadingElement>(null)
  // 画像が無い・危ない・読み込みに失敗したときは、画像の枠を出さずにリード・要点へ進む(仕様 5 章。2026-12-13 案D)
  const thumb = useThumb(item.imageUrl)
  const body = item.points.length > 0 ? bodyParagraphs(item.summary) : []

  // 開いた記事の記録(詳細設計 7.5)。前後に移ったら、その記事も記録する(同じ記事は1回だけ)
  const recordOpen = useRecordOpen()
  useEffect(() => {
    recordOpen(item.id)
  }, [recordOpen, item.id])

  // 左右のスワイプで前後のニュースへ(仕様 7 章)。移り方は下の「前後のニュース」のリンクと同じ(URL が変わり、「戻る」で戻れる)
  const swipeRef = useRef<HTMLDivElement>(null)
  const swipeHandlers = useSwipe(swipeRef, {
    canLeft: nav.next !== null,
    canRight: nav.prev !== null,
    onLeft: () => {
      if (nav.next !== null) navigate(routeOf(nav.next))
    },
    onRight: () => {
      if (nav.prev !== null) navigate(routeOf(nav.prev))
    },
  })

  // ネタが切り替わったら、見出しに焦点を移す(読み上げにも「新しいネタに移った」と伝わる)
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true })
  }, [item.id])

  const backLabel = '一覧に戻る'
  const hero = thumb.shown ? (
    <div className={styles.hero}>
      <Thumb thumb={thumb} eager />
    </div>
  ) : null

  return (
    <article className={styles.detail} aria-labelledby="item-title" {...swipeHandlers}>
      {/* 読了バーは画面に固定するため、スワイプで動く枠の外に置く(中に置くと、記事と一緒に動く) */}
      <ReadingProgress />
      <div ref={swipeRef} className={styles.swipe}>
        {/* 戻るリンクは1行に独立させ、ジャンル名はその下の行(仕様 4 章-5) */}
        <a className={styles.back} href={hrefFor(back)}>
          <Icon name="back" />
          {backLabel}
        </a>
        <span className={pageStyles.label}>{genreLabel}</span>
        <h1 id="item-title" ref={titleRef} className={styles.title} tabIndex={-1}>
          {item.title !== '' ? item.title : '(見出しなし)'}
        </h1>
        <div className={styles.metaRow}>
          <span>{itemSourceName(item, genreLabel)}</span>
          {/* 元記事の公開日(無ければ「公開日不明」)。配信日は年を残し、狭い幅にも収まる短い表記にする */}
          <span>{formatPublishedDate(item.publishedAt)}</span>
          <span>配信 <time dateTime={item.date}>{item.date}</time></span>
          {/* 「1 / 7」は読み上げで意味が伝わらないので、読み上げには「7本中1本目」を渡す */}
          <span>
            <span aria-hidden="true">
              {nav.position} / {nav.total}
            </span>
            <span className="visually-hidden">
              {nav.total}本中{nav.position}本目
            </span>
          </span>
          {/* 保存ボタンは媒体・日付の行の右端に置き、要点までの距離を縮める(2026-12-13 デザイン会議 PR 91) */}
          <span className={styles.metaSave}>
            <SaveButton id={item.id} />
          </span>
        </div>

        {item.lead !== '' ? <p className={styles.lead}>{item.lead}</p> : null}

        {item.points.length > 0 || item.summary !== '' ? (
          // 本文が続くときは、箱の下を本文までの間にする。続かないときは、すぐ下の AI の注記に寄せる
          <section className={body.length > 0 ? styles.box : styles.boxBeforeNote} aria-labelledby="item-points">
            <h2 id="item-points" className={pageStyles.label}>
              要点
            </h2>
            {/* 箇条のデータ(points)があれば箇条、無ければ summary を段落のまま。文を切って箇条を作らない */}
            {item.points.length > 0 ? (
              <ul className={styles.points}>
                {item.points.map((point, index) => (
                  // 同じ文の箇条が重なることがあるため、順番を鍵にする(並びは変わらない)
                  <li key={index}>{point}</li>
                ))}
              </ul>
            ) : (
              <p className={styles.boxText}>{item.summary}</p>
            )}
          </section>
        ) : null}

        {/* 写真は要点の後、本文の前に置く(要点を先に読めるように。2026-12-13 デザイン会議 PR 91)。
            本文が無いときは、要点の箱に寄せた AI の注記の後に置く */}
        {body.length > 0 ? hero : null}

        {/* 本文:points と summary の両方があるときだけ、summary を段落に分けて出す(points が無いときは上の要点の欄に出すので、2回出さない) */}
        {body.length > 0 ? (
          <section className={styles.body} aria-labelledby="item-body">
            <h2 id="item-body" className={pageStyles.label}>
              本文
            </h2>
            {body.map((paragraph, index) => (
              // 同じ文の段落が重なることがあるため、順番を鍵にする(並びは変わらない)
              <p key={index} className={styles.bodyParagraph}>
                {paragraph}
              </p>
            ))}
          </section>
        ) : null}

        {/* AI の注記は、本文の後(本文が無ければ要点の後) */}
        {item.points.length > 0 || item.summary !== '' ? <p className={styles.aiNoteBlock}>要点と本文は、元の記事をもとにAIがまとめたものです。</p> : null}
        {body.length === 0 ? hero : null}

        {item.excerpt !== '' ? (
          <section className={styles.excerpt} aria-labelledby="item-excerpt">
            <h2 id="item-excerpt" className={pageStyles.label}>
              元記事の抜粋
            </h2>
            {/* 原文を手を加えずに引用する。文字のまま出す(HTML として解釈しない) */}
            <blockquote className={styles.quote}>{item.excerpt}</blockquote>
          </section>
        ) : null}

        {/* 「試してみる/確かめること」「気をつけること」は出さない(データの tryit・caution は消さず、画面で使わないだけ。詳細設計 5.5.3) */}
        <SourceLink url={item.sourceUrl} title={item.sourceTitle} />

        {/* 4つのどれも無いときは、見出しだけが残らないように section ごと出さない(詳細設計 5.9.2、依頼 19-2) */}
        {item.slot !== '' || item.trust !== '' || item.categories.length > 0 || item.tags.length > 0 ? (
          <section aria-labelledby="item-about">
            <h2 id="item-about" className={styles.bodyHeading}>
              このニュースについて
            </h2>
            <dl className={styles.fields}>
              {item.slot !== '' ? <Field label="コーナー" value={item.slot} /> : null}
              {item.trust !== '' ? <Field label="情報の確かさ" value={item.trust} /> : null}
              {item.categories.length > 0 ? <Field label="カテゴリ" value={item.categories.join('、')} /> : null}
              {item.tags.length > 0 ? <Field label="タグ" value={<TagLinks tags={item.tags} />} /> : null}
            </dl>
          </section>
        ) : null}

        <nav className={styles.pager} aria-label="前後のニュース">
          {nav.prev !== null ? (
            <a className={styles.pagerLink} href={hrefFor(routeOf(nav.prev))} rel="prev">
              前のニュース
            </a>
          ) : (
            <span className={styles.pagerDisabled}>前のニュース</span>
          )}
          <span className={styles.pagerPosition} aria-hidden="true">
            {nav.position} / {nav.total}
          </span>
          {nav.next !== null ? (
            <a className={styles.pagerLink} href={hrefFor(routeOf(nav.next))} rel="next">
              次のニュース
            </a>
          ) : (
            <a className={styles.pagerLink} href={hrefFor(back)}>
              {backLabel}
            </a>
          )}
        </nav>
      </div>
    </article>
  )
}

/** 本文の段落:summary を改行(1つ以上)で分け、空白だけの段落は捨てる。文字のまま(HTML として解釈しない) */
function bodyParagraphs(summary: string): string[] {
  return summary
    .split(/[\r\n]+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')
}

/**
 * タグごとに、検索の結果(#/search?q=<タグ>)へのリンクにする(詳細設計 5.9.1、依頼 19-1)。
 * タグは外から来た文字なので、href は hrefFor で作る(URLSearchParams で符号化され、#/search?q= の外へは出ない)。
 * 文字は React の標準の描画だけで出す
 */
function TagLinks({ tags }: { tags: readonly string[] }) {
  return (
    <span className={styles.tags}>
      {tags.map((tag, index) => (
        <span key={`${String(index)}-${tag}`} className={styles.tagItem}>
          {index > 0 ? <span aria-hidden="true">、</span> : null}
          <a className={styles.tagLink} href={hrefFor({ name: 'search', q: tag })}>
            {tag}
          </a>
        </span>
      ))}
    </span>
  )
}

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className={styles.field}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
