// アプリの骨組み(仕様 3 章):上のバー + 左メニュー(PC)/ジャンルのタブ(スマホ)+ 中央 + 右の列(PC)+ 下のメニュー(スマホ)
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { isSettingsLike, navigate, parseHash, screenKey, useRoute, type AccountPage, type Route } from './app/router.ts'
import { AccountContext, useAccount, type Account } from './app/session.ts'
import { EmptyState } from './components/EmptyState.tsx'
import { ErrorState } from './components/ErrorState.tsx'
import { AddToHomeScreen } from './components/AddToHomeScreen.tsx'
import pageStyles from './components/page.module.css'
import { GenreTabs, neighborTabs } from './components/GenreTabs.tsx'
import { LoadingState } from './components/LoadingState.tsx'
import { MobileNav } from './components/MobileNav.tsx'
import { PullIndicator } from './components/PullIndicator.tsx'
import { RightRail } from './components/RightRail.tsx'
import { ScrollTopButton } from './components/ScrollTopButton.tsx'
import { Sidebar } from './components/Sidebar.tsx'
import { ToastProvider, useToast } from './components/Toast.tsx'
import { TopBar } from './components/TopBar.tsx'
import { DataProvider, useData, useReloadData } from './data/DataProvider.tsx'
import { feedErrorMessage, type Backend, type Membership } from './data/backend.ts'
import { INVITE_CODE_PATTERN } from './lib/loginId.ts'
import { createDefaultFeedSeenStore, FeedSeenProvider, seenGroupOf, useFeedSeen, useFeedSeenStore, type FeedSeenStore, type SeenGroup } from './data/feedSeen.ts'
import { announcements, countNew, latestDate, vulnerabilities } from './data/queries.ts'
import { supabaseData, type LoadedData } from './data/source.ts'
import { createOpenRecorder, OpenRecorderProvider } from './data/openRecorder.ts'
import { createRemoteUserStore } from './data/remoteUserStore.ts'
import { createDefaultUserStore, UserStoreProvider, useUserState, type LocalUserStore } from './data/userStore.ts'
import { formatDateHeader, tokyoToday } from './lib/format.ts'
import { CUSTOM_MEDIA } from './lib/customMedia.ts'
import { useMediaQuery } from './lib/useMediaQuery.ts'
import { useAppUpdate } from './lib/appUpdate.ts'
import { UpdateNotice } from './components/UpdateNotice.tsx'
import { useScrollMemory } from './lib/useScrollMemory.ts'
import { useSwipe } from './lib/useSwipe.ts'
import { ArchiveScreen } from './screens/ArchiveScreen.tsx'
import { FeedScreen } from './screens/FeedScreen.tsx'
import { GenreScreen } from './screens/GenreScreen.tsx'
import { HomeScreen } from './screens/HomeScreen.tsx'
import { ItemScreen } from './screens/ItemScreen.tsx'
import { InviteScreen } from './screens/InviteScreen.tsx'
import { LoginScreen } from './screens/LoginScreen.tsx'
import { AuthenticatorScreen } from './screens/security/AuthenticatorScreen.tsx'
import { SavedScreen } from './screens/SavedScreen.tsx'
import { SearchScreen } from './screens/SearchScreen.tsx'
import { HelpScreen } from './screens/HelpScreen.tsx'
import { SettingsScreen } from './screens/SettingsScreen.tsx'
import { TimelineScreen } from './screens/TimelineScreen.tsx'
import { AccountScreen } from './screens/account/AccountScreen.tsx'
import { WeeklyScreen } from './screens/WeeklyScreen.tsx'
import { VulnDetailScreen } from './screens/VulnDetailScreen.tsx'
import { VulnScreen } from './screens/VulnScreen.tsx'
import styles from './App.module.css'

const APP_TITLE = 'NODAL'

/** 公式情報の「新着」(詳細設計 5.12.3)。newSince は一覧の行に印を付ける基準(画面に入る前に見た時刻) */
interface Freshness {
  newSince: string | null
  newVulnCount: number
}

function newsScreenFor(route: Route, data: LoadedData, homeIntro: boolean, fresh: Freshness) {
  switch (route.name) {
    case 'home':
      return <HomeScreen data={data} intro={homeIntro} newVulnCount={fresh.newVulnCount} />
    case 'genre':
      return <GenreScreen data={data} id={route.id} kind={route.kind} />
    case 'feed':
      return <FeedScreen data={data} kind={route.kind} newSince={fresh.newSince} />
    case 'vuln':
      return <VulnScreen data={data} severity={route.severity} newSince={fresh.newSince} />
    case 'vuln-detail':
      return <VulnDetailScreen data={data} id={route.id} severity={route.severity ?? 'all'} />
    case 'item':
      return <ItemScreen data={data} id={route.id} from={route.from} />
    case 'saved':
      return <SavedScreen data={data} />
    case 'archive':
      // 「今日」は日本時間で決める(端末のタイムゾーンに依らない)。表示のたびに今の時刻から作る
      return <ArchiveScreen data={data} date={route.date} today={tokyoToday(new Date())} />
    case 'search':
      return <SearchScreen data={data} q={route.q} />
    case 'timeline':
      return <TimelineScreen data={data} tag={route.tag} />
    case 'weekly':
      return <WeeklyScreen data={data} end={route.end} />
  }
}

function settingsScreenFor(route: Route, loadedAt: Date | null) {
  switch (route.name) {
    case 'settings':
      return <SettingsScreen loadedAt={loadedAt} />
    case 'help':
      return <HelpScreen />
    case 'account':
      return <AccountRoute page={route.page} loadedAt={loadedAt} />
    default:
      return null
  }
}

/** アカウント:ログイン中だけ。ログインしていない(見本のデータ)ときは設定へ */
function AccountRoute({ page, loadedAt }: { page: AccountPage; loadedAt: Date | null }) {
  const account = useAccount()
  return account === null ? <SettingsScreen loadedAt={loadedAt} /> : <AccountScreen account={account} page={page} />
}

/**
 * 戻ったときに前の位置へ戻す一覧の画面(詳細設計 5.7.3):トップ・ジャンル・保存・バックナンバー・さがす・公式情報・脆弱性の一覧。
 * 詳細(ニュース・脆弱性)と設定は入れない(いつも先頭。詳細は、設定へ移る・設定から戻るときだけ keepsPosition で位置を保つ)
 */
function isListHash(hash: string): boolean {
  switch (parseHash(hash).name) {
    case 'home':
    case 'genre':
    case 'saved':
    case 'archive':
    case 'search':
    case 'timeline':
    case 'weekly':
    case 'feed':
    case 'vuln':
      return true
    case 'item':
    case 'vuln-detail':
    case 'settings':
    case 'help':
    case 'account':
      return false
  }
}

/**
 * 位置を覚える・戻す画面か。hash はその画面、other は相手の画面(離れるときは移る先、来たときは来る前の画面)。
 * 一覧はいつも。詳細も、設定へ移る・設定から戻るときだけは位置を保つ(設定を見て戻ったら、読んでいた所から続ける)
 */
function keepsPosition(hash: string, other: string): boolean {
  return isListHash(hash) || isSettingsLike(parseHash(other))
}

function restoreListFocus(hash: string, previous: string) {
  const detail = parseHash(previous)
  if (!isListHash(hash) || (detail.name !== 'item' && detail.name !== 'vuln-detail')) return

  // 絞り込みなどの戻り先が変わっても、同じ種類・ID の行を探す。
  const link = Array.from(document.querySelectorAll<HTMLAnchorElement>('main a[href^="#/"]')).find((a) => {
    const route = parseHash(a.hash)
    return route.name === detail.name && route.id === detail.id
  })
  const target = link ?? document.querySelector<HTMLElement>('main h1')
  if (target && !link) target.tabIndex = -1
  target?.focus({ preventScroll: true })
}

/** 右の列を出す画面(詳細と脆弱性の一覧では出さない) */
function hasRail(route: Route): boolean {
  return (
    route.name === 'home' ||
    route.name === 'genre' ||
    route.name === 'feed' ||
    route.name === 'saved' ||
    route.name === 'archive' ||
    route.name === 'search' ||
    route.name === 'timeline' ||
    route.name === 'weekly'
  )
}

function Shell() {
  const route = useRoute()
  const state = useData()
  const reload = useReloadData()
  const data = state.status === 'ready' ? state.data : null
  const settingsScreen = state.status === 'loading' ? null : settingsScreenFor(route, state.status === 'ready' ? state.loadedAt : null)
  const genres = useMemo(() => (data === null ? [] : data.genres), [data])
  const savedCount = useUserState().saved.length
  const vulnCount = state.status === 'error' ? undefined : data === null ? 0 : vulnerabilities(data.feed).length
  const date = data === null ? null : latestDate(data.items)

  // 公式情報の「新着」(詳細設計 5.12.3)。前に見た時刻は端末の中だけ(DB には書かない)
  const seenStore = useFeedSeenStore()
  const seen = useFeedSeen()
  const newFeedCount = data === null ? 0 : countNew(announcements(data.feed), seen.feed)
  const newVulnCount = data === null ? 0 : countNew(vulnerabilities(data.feed), seen.vuln)
  // 一覧の行の「新着」は、その群の画面に入る前に見た時刻で決める(入った直後に時刻を書き換えても、印は消さない)。
  // 群が変わったときだけ描画中に取り直す(トップの登場アニメと同じ形)
  const group = seenGroupOf(route)
  const [shownGroup, setShownGroup] = useState<SeenGroup | null>(null)
  const [newSince, setNewSince] = useState<string | null>(null)
  if (shownGroup !== group) {
    setShownGroup(group)
    setNewSince(group === null ? null : seen[group])
  }
  // 初めて使う端末では、今の時刻を「見た時刻」にする(過去 90 日の全部を新着にしない)
  useEffect(() => {
    const now = new Date().toISOString()
    const initial = seenStore.getState()
    if (initial.feed === null) seenStore.markSeen('feed', now)
    if (initial.vuln === null) seenStore.markSeen('vuln', now)
  }, [seenStore])
  // 公式情報の画面を開いたら(読めたときだけ)、その群を見た時刻を今にする。開いたまま読み直したときも今にする
  useEffect(() => {
    if (group !== null && data !== null) seenStore.markSeen(group, new Date().toISOString())
  }, [group, data, seenStore])

  // トップの登場アニメは最初の表示だけ:トップを表示したあとで別の画面に移ったら、以後は付けない。
  // 描画中に前の画面と比べて state を直す(React の推奨する形。StrictMode の2回の mount でも途中で切れない)
  const [homeIntroPlayed, setHomeIntroPlayed] = useState(false)
  const [shownScreen, setShownScreen] = useState(route.name)
  if (shownScreen !== route.name) {
    setShownScreen(route.name)
    if (shownScreen === 'home' && data !== null) setHomeIntroPlayed(true)
  }

  // 画面の種類が変わったら、一覧(と設定から戻った画面)なら前にいた位置へ、それ以外は先頭へ(絞り込みを変えただけのときは動かさない。詳細設計 5.7.3)
  useScrollMemory({ screenKey: screenKey(route), ready: data !== null || settingsScreen !== null, keepsPosition, restoreFocus: restoreListFocus })

  // 引っぱって更新で指に付けて動かす枠(上のバー・ジャンルのタブ・本文)。下のメニュー・「先頭へ戻る」・トーストはこの外
  const pullRef = useRef<HTMLDivElement>(null)

  // スマホでは、トップ・ジャンルの一覧を左右にスワイプして隣のタブへ移る(K-082)。
  // 移り方はタブを押したときと同じ(URL が変わり、「戻る」で戻れる)。端のタブの外へは移らない
  const mobile = useMediaQuery(CUSTOM_MEDIA['--bp-mobile'])
  const neighbors = neighborTabs(route, genres)
  const tabSwipe = mobile && state.status === 'ready' && (neighbors.prev !== null || neighbors.next !== null)
  const tabSwipeRef = useRef<HTMLElement>(null)
  // 開いたままの画面が古い版のときの案内(FUT-05)
  const updateAvailable = useAppUpdate()
  // 画面の題名(タブ・履歴・読み上げ)を、その画面の見出しに合わせる(WCAG 2.4.2)。見出しは外から来た文字のこともあるが、
  // document.title は文字として入るだけで HTML として解釈されない。描画の後に h1 を読むので、画面ごとの見出しの作りに依らない
  useEffect(() => {
    const heading = document.querySelector('#main h1')?.textContent?.trim() ?? ''
    document.title = heading === '' ? APP_TITLE : `${heading} - ${APP_TITLE}`
  })
  useEffect(
    () => () => {
      document.title = APP_TITLE
    },
    [],
  )
  const tabSwipeHandlers = useSwipe(tabSwipeRef, {
    canLeft: neighbors.next !== null,
    canRight: neighbors.prev !== null,
    onLeft: () => {
      if (neighbors.next !== null) navigate(neighbors.next)
    },
    onRight: () => {
      if (neighbors.prev !== null) navigate(neighbors.prev)
    },
    screen: screenKey(route),
  })

  return (
    <div className={styles.app}>
      <a className={styles.skip} href="#main">
        本文へ移動
      </a>
      <div ref={pullRef} className={styles.pullArea}>
        {/* 引っぱって更新(スマホのタッチだけ)。データを読めているときだけ受ける */}
        <PullIndicator targetRef={pullRef} enabled={state.status === 'ready'} />
        <TopBar route={route} dateLabel={date === null ? '' : `最新配信 ${formatDateHeader(date)}`} data={data} />
        {/* ジャンルの帯は、ジャンルを選ぶ画面(ホームとジャンル)だけに出す。記事・脆弱性・公式情報・保存などでは隠し、
            スマホの画面の上を本文に使う(2026-12-14 デザイン会議 C7、オーナーが画像で選択。前は設定・アカウントだけ隠していた) */}
        {route.name === 'home' || route.name === 'genre' ? <GenreTabs route={route} genres={genres} /> : null}
        <div className={styles.workspace}>
          <Sidebar route={route} genres={genres} vulnCount={vulnCount} savedCount={savedCount} newFeedCount={newFeedCount} newVulnCount={newVulnCount} />
          <main id="main" className={styles.main} tabIndex={-1}>
            {updateAvailable ? <UpdateNotice /> : null}
            {state.status === 'loading' ? (
              <LoadingState />
            ) : state.status === 'error' && settingsScreen === null ? (
              <ErrorState detail={state.message} onRetry={reload} />
            ) : data?.source === 'supabase' && data.items.length === 0 && settingsScreen === null ? (
              // Supabase から1本も読めないとき。RLS で許可ユーザー以外は 0 行になる(エラーにはならない)。
              // 設定・アカウント・使い方は開ける(アカウントにログアウトのボタンがあるため)
              <EmptyState title="表示できるニュースがありません" text="このアカウントには閲覧の許可がない可能性があります。" spaced />
            ) : (
              <div className={hasRail(route) ? styles.contentGrid : route.name === 'item' ? styles.contentDetail : styles.contentSingle}>
                <section
                  key={tabSwipe ? screenKey(route) : undefined}
                  ref={tabSwipeRef}
                  className={tabSwipe ? `${styles.mainColumn} ${styles.tabSwipe}` : styles.mainColumn}
                  {...(tabSwipe ? tabSwipeHandlers : {})}
                >
                  {settingsScreen ?? (data === null ? null : newsScreenFor(route, data, !homeIntroPlayed, { newSince, newVulnCount }))}
                </section>
                {data !== null && hasRail(route) ? <RightRail data={data} /> : null}
              </div>
            )}
          </main>
        </div>
      </div>
      <ScrollTopButton />
      <MobileNav route={route} newFeedCount={newFeedCount} newVulnCount={newVulnCount} />
    </div>
  )
}

// secondStep:1段目は済んだが、認証アプリの6桁がまだ(詳細設計 9.3)。データは読まず、ログインの画面の6桁の欄だけを出す
type SessionState = 'checking' | 'signedOut' | 'secondStep' | 'signedIn'

/**
 * 招待の URL(#/invite/<コード>)で開いたら、コードを受け取って URL から消す(履歴・画面の共有に残さない)。
 * 形が違えば null。docs/design-review/2026-12-13-invite.md
 */
export function takeInviteCode(): string | null {
  const hash = window.location.hash
  if (!hash.startsWith('#/invite/')) return null
  // 形が違う招待のパス(末尾の / や ? 付きなど)も URL から消す(残すとコードの一部が履歴に残り、hashchange の知らせも繰り返しうる)
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}#/home`)
  const match = /^#\/invite\/([^/?]*)$/.exec(hash)
  const code = (match?.[1] ?? '').toLowerCase()
  return INVITE_CODE_PATTERN.test(code) ? code : null
}

/** ログインの後の確かめ:checking(読んでいる)/setup(認証アプリの登録が要る。招待で入った人)/error(通信などで読めない)/ready */
type GateState = 'checking' | 'setup' | 'error' | 'ready'

/** app_users の本人の行と、次に出す画面。行が無いのは ready(許可の無い人は RLS で 0 行)。読めなければ error(行なしと区別して再試行させる) */
async function gateOf(backend: Backend): Promise<[Membership | null, GateState]> {
  try {
    const row = await backend.auth.membership()
    if (row?.mfaRequired !== true) return [row, 'ready']
    const factors = await backend.auth.listTotp()
    return [row, factors.some((factor) => factor.verified) ? 'ready' : 'setup']
  } catch {
    return [null, 'error']
  }
}

/** ログイン中だけ置く、保存の置き場と開いた記事の記録(アカウント。詳細設計 7.3・7.5)。ログインのたびに作り直す */
function AccountSaves({ backend, localStore, children }: { backend: Backend; localStore: LocalUserStore; children: ReactNode }) {
  const toast = useToast()
  const remote = useMemo(
    () => createRemoteUserStore(backend.saves, localStore, toast.show, () => backend.opens.removeAll()),
    [backend, localStore, toast],
  )
  const recordOpen = useMemo(() => createOpenRecorder(backend.opens), [backend])
  useEffect(() => {
    void remote.start()
  }, [remote])
  return (
    <UserStoreProvider value={remote}>
      <OpenRecorderProvider value={recordOpen}>{children}</OpenRecorderProvider>
    </UserStoreProvider>
  )
}

interface SupabaseRootProps {
  backend: Backend
  /** 端末の置き場(フェーズ1の保存を移す元。ログアウトで消す) */
  localStore: LocalUserStore
  seenStore: FeedSeenStore
}

/** Supabase モード:セッションが無ければログインだけを出し、あればネタを Supabase から読んで画面を出す */
function SupabaseRoot({ backend, localStore, seenStore }: SupabaseRootProps) {
  const [session, setSession] = useState<SessionState>('checking')
  // ログイン中の人のメールアドレス(設定の画面に出す)
  const [email, setEmail] = useState<string | null>(null)
  // 表示名(未設定なら null。メニューと Profile に出す)
  const [displayName, setDisplayName] = useState<string | null>(null)
  // 招待の URL で開いたときのコード(ログインしていないときだけ使う)
  const [inviteCode, setInviteCode] = useState<string | null>(takeInviteCode)
  // app_users の本人の行と、認証アプリの登録が要るか
  const [membership, setMembership] = useState<Membership | null>(null)
  const [gate, setGate] = useState<GateState>('checking')
  // 招待で入った人が認証アプリの登録を済ませた直後だけ、ホーム画面に追加の案内を挟む(登録の最後の画面)
  const [justJoined, setJustJoined] = useState(false)
  // 起動の後に招待の URL へ移ったとき(開いているタブのアドレス欄に貼ったときなど)も受け取り、URL から消す
  useEffect(() => {
    const onHash = () => {
      if (!window.location.hash.startsWith('#/invite/')) return
      const code = takeInviteCode()
      // ログイン中は受け取らない(URL から消すだけ)。ログアウトの後に作成の画面を出さないため
      if (code !== null && session !== 'signedIn') setInviteCode(code)
      // URL は #/home に置き換えた(replaceState は hashchange を出さない)ので、画面の行き先にも知らせる。
      // 置き換えられたときだけ送る(送った知らせでここへ戻っても、招待のパスでなければすぐ抜ける)
      if (!window.location.hash.startsWith('#/invite/')) window.dispatchEvent(new HashChangeEvent('hashchange'))
    }
    window.addEventListener('hashchange', onHash)
    return () => {
      window.removeEventListener('hashchange', onHash)
    }
  }, [session])

  // 端末に残したデータを消す(ASVS V14.3.1。詳細設計 7.4)。ログアウトのボタンでも、セッションが無い・切れた・ほかのタブで
  // ログアウトした(ログイン画面を出す)ときでも同じに消す(閉じている間に切れたときも、次に開いたときに消える)。
  // ただし、まだアカウントへ移せていない端末の保存は、消すと戻せないので保存だけを残し、次のログインで移す
  // (前の版の評価・メモと新着の時刻は消す)
  const wipeDevice = useCallback(() => {
    seenStore.clear()
    if (localStore.getState().saved.length === 0) localStore.clear()
    else localStore.clearFeedback()
  }, [localStore, seenStore])

  useEffect(
    () =>
      backend.auth.watchSession((status, sessionEmail, sessionName) => {
        if (status === 'signed-out') wipeDevice()
        setSession(status === 'signed-in' ? 'signedIn' : status === 'needs-second-step' ? 'secondStep' : 'signedOut')
        setEmail(status === 'signed-in' ? sessionEmail : null)
        setDisplayName(status === 'signed-in' ? sessionName : null)
      }),
    [backend, wipeDevice],
  )

  // ネタと公式フィードを並べて読む。ネタの失敗は画面全体のエラー(例外のまま)。
  // 公式フィードだけの失敗は、feed を空にして文を添え、ネタは出す(見本のフィードに切り替えない)
  const load = useCallback(async () => {
    const [items, feed] = await Promise.all([
      backend.loadItems(),
      backend.loadFeed().then(
        (entries) => ({ entries, error: null }),
        (error: unknown) => ({ entries: [], error: feedErrorMessage(error) }),
      ),
    ])
    return supabaseData(items, feed.entries, feed.error)
  }, [backend])

  const onSignedIn = useCallback(() => {
    // ログインしたらホームから始める(前にログアウトした画面に戻らない)。
    // 画面をログイン済みにするのは watchSession の知らせ(signed-in)だけ。ここで決めると、2段目待ちを上書きしうる(詳細設計 9.3)
    navigate({ name: 'home' })
  }, [])

  // ログアウト:すぐに DataProvider ごと外して、読み込んだネタを手放す(終わるまでは読み込み中の表示。ボタンも消える)。
  // 端末に残したデータも、通信の結果を待たずに消す
  const signOut = useCallback(() => {
    wipeDevice()
    setSession('checking')
    void backend.auth.signOut().finally(() => {
      setSession('signedOut')
      // 通信の失敗でログアウトの知らせが来ないときも、メールアドレスを手放す
      setEmail(null)
      setDisplayName(null)
    })
  }, [backend, wipeDevice])

  // ログインしたら、app_users の本人の行を読む。招待で入った人(mfa_required)で認証アプリが未登録なら、先に登録の画面を出す。
  // 読めないときは今までどおりの画面にする(読めるデータは RLS が決める。登録が要る人は items が 0 行になる)
  // ログインの状態が変わったら確かめ直す(同じ端末で別の人が入ったときに、前の人の結果を使わない)。gateRun は登録の後の確かめ直し
  const [gateRun, setGateRun] = useState(0)
  const gateKey = `${session}:${email ?? ''}`
  const [gateSession, setGateSession] = useState(gateKey)
  if (gateSession !== gateKey) {
    setGateSession(gateKey)
    setGate('checking')
    if (session !== 'signedIn') setJustJoined(false)
    // 作成が済んでログインしたら、使った招待のコードは手放す(ログアウトの後に作成の画面をまた出さない)
    if (session === 'signedIn') setInviteCode(null)
  }
  useEffect(() => {
    if (session !== 'signedIn') return
    let alive = true
    gateOf(backend).then(([row, next]) => {
      if (!alive) return
      setMembership(row)
      setGate(next)
    }, () => undefined)
    return () => {
      alive = false
    }
  }, [session, email, backend, gateRun])

  const account = useMemo<Account>(
    () => ({ email, displayName, signOut, auth: backend.auth, invites: membership?.isOwner === true ? backend.invites : null }),
    [email, displayName, signOut, backend, membership],
  )

  if (session === 'checking') {
    return (
      <main id="main" className={styles.main}>
        <LoadingState />
      </main>
    )
  }
  // 2段目待ちに変わったら key で作り直し、6桁の欄から始める
  if (session === 'signedOut' && inviteCode !== null) {
    return (
      <InviteScreen
        auth={backend.auth}
        code={inviteCode}
        onCancel={() => {
          setInviteCode(null)
        }}
      />
    )
  }
  if (session === 'signedOut' || session === 'secondStep') {
    return <LoginScreen key={session} auth={backend.auth} onSignedIn={onSignedIn} secondStep={session === 'secondStep'} />
  }
  if (gate === 'checking') {
    return (
      <main id="main" className={styles.main}>
        <LoadingState />
      </main>
    )
  }
  if (gate === 'error') {
    // 本人の行を読めないまま画面を出すと、オーナーの Invites などが理由なく消える。読み直しとログアウトを出す
    return (
      <main id="main" className={`${styles.main} ${styles.setup}`}>
        <div className={styles.setupBar}>
          <button type="button" className={styles.setupSignOut} onClick={signOut}>
            ログアウト
          </button>
        </div>
        <ErrorState
          onRetry={() => {
            setGate('checking')
            setGateRun((n) => n + 1)
          }}
        />
      </main>
    )
  }
  if (gate === 'setup') {
    // 招待で入った人の最初の登録。済むまでニュースは出さない(DB も aal2 まで 0 行)
    return (
      <main id="main" className={`${styles.main} ${styles.setup}`}>
        {/* 出口:共有の端末などで作成だけして離れても、次の人がこのアカウントに認証アプリを登録できないように、ここでログアウトできる */}
        <div className={styles.setupBar}>
          <button type="button" className={styles.setupSignOut} onClick={signOut}>
            ログアウト
          </button>
        </div>
        <AuthenticatorScreen
          auth={backend.auth}
          required
          onDone={() => {
            navigate({ name: 'home' })
            setJustJoined(true)
            setGate('checking')
            setGateRun((n) => n + 1)
          }}
        />
      </main>
    )
  }
  if (justJoined) {
    return (
      <main id="main" className={`${styles.main} ${styles.setup}`}>
        <h1 className={pageStyles.heading}>登録が済みました</h1>
        <p className={styles.welcomeText}>次回から、アカウント名とパスワードのあとに認証アプリの6桁を入れてログインします。</p>
        <AddToHomeScreen />
        <button
          type="button"
          className={styles.welcomeNext}
          onClick={() => {
            setJustJoined(false)
          }}
        >
          ニュースを読む
        </button>
      </main>
    )
  }
  return (
    <AccountContext value={account}>
      <AccountSaves backend={backend} localStore={localStore}>
        <DataProvider load={load}>
          <Shell />
        </DataProvider>
      </AccountSaves>
    </AccountContext>
  )
}

interface AppProps {
  /** 試験で差し替えるため */
  load?: () => Promise<LoadedData>
  /** 端末の保存(と前の版の評価・メモ)の置き場。試験で差し替えるため。既定は端末の localStorage。
   *  Supabase モードでは、ログイン中の保存はアカウントに置き、ここはフェーズ1の保存を移す元になる */
  userStore?: LocalUserStore
  /** 公式情報を前に見た時刻の置き場。試験で差し替えるため。既定は端末の localStorage */
  feedSeenStore?: FeedSeenStore
  /** Supabase モードのときだけ渡す(main.tsx が環境変数を見て決める)。無ければ今までどおり local-data → fixtures */
  backend?: Backend
}

export function App({ load, userStore, feedSeenStore, backend }: AppProps) {
  const store = useMemo(() => userStore ?? createDefaultUserStore(), [userStore])
  const seenStore = useMemo(() => feedSeenStore ?? createDefaultFeedSeenStore(), [feedSeenStore])
  return (
    <UserStoreProvider value={store}>
      <FeedSeenProvider value={seenStore}>
      <ToastProvider>
        {backend === undefined ? (
          <DataProvider load={load}>
            <Shell />
          </DataProvider>
        ) : (
          <SupabaseRoot backend={backend} localStore={store} seenStore={seenStore} />
        )}
      </ToastProvider>
      </FeedSeenProvider>
    </UserStoreProvider>
  )
}
