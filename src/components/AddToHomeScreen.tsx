// ホーム画面に追加の案内(招待の最後の画面から呼ぶ)。
// ホーム画面から開いている(standalone)ときは何も出さない。iPhone・iPad と Android で手順を分け、それ以外の端末には短い一文だけを出す。
// 端末の判定は表示の出し分けだけに使う(間違えても、手順が合わないだけで害はない)
import { Icon } from './Icon.tsx'
import styles from './AddToHomeScreen.module.css'

export type HomeScreenPlatform = 'ios' | 'android' | 'other' | 'installed'

interface NavigatorLike {
  userAgent: string
  platform?: string
  maxTouchPoints?: number
  /** iPhone の Safari だけが持つ。ホーム画面から開くと true */
  standalone?: boolean
}

/** 今の端末を決める。試験では nav と standaloneQuery を差し替える */
export function detectHomeScreenPlatform(
  nav: NavigatorLike = navigator,
  // matchMedia の無い環境(古いブラウザ・試験の jsdom)では、ホーム画面から開いていないとみなす
  standaloneQuery: () => boolean = () => typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches,
): HomeScreenPlatform {
  if (nav.standalone === true || standaloneQuery()) return 'installed'
  // iPadOS 13 以降の Safari は Mac と同じ名乗りをするので、指で触れる Mac を iPad とみなす
  if (/iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1)) return 'ios'
  if (nav.userAgent.includes('Android')) return 'android'
  return 'other'
}

interface Step {
  icon?: 'share' | 'plusSquare'
  text: string
}

/** ホーム画面に追加の手順。使い方の画面(HelpScreen)でも同じ文言を使う */
export const HOME_SCREEN_STEPS: Record<'ios' | 'android', Step[]> = {
  ios: [
    { icon: 'share', text: 'Safari の共有のボタンを押します。見当たらないときは「…」のメニューから開きます' },
    { icon: 'plusSquare', text: 'メニューを下へ送り、「ホーム画面に追加」を選びます' },
    { text: '右上の「追加」を押すと、ホーム画面に NODAL のアイコンが並びます' },
  ],
  android: [
    { text: '右上のメニューのボタンを押します' },
    { icon: 'plusSquare', text: '「ホーム画面に追加」か「アプリをインストール」を選びます' },
    { text: '「追加」か「インストール」を押すと、ホーム画面に NODAL のアイコンが並びます' },
  ],
}

interface AddToHomeScreenProps {
  /** 試験で端末を決め打ちする。省略すると今の端末から決める */
  platform?: HomeScreenPlatform
}

export function AddToHomeScreen({ platform = detectHomeScreenPlatform() }: AddToHomeScreenProps) {
  if (platform === 'installed') return null
  return (
    <section className={styles.panel} aria-labelledby="a2hs-title">
      <p className={styles.kicker}>NEXT</p>
      <h2 id="a2hs-title" className={styles.title}>
        ホーム画面に追加
      </h2>
      {platform === 'other' ? (
        <p className={styles.text}>スマートフォンで開くと、ホーム画面のアイコンからすぐに開けるようになります。</p>
      ) : (
        <>
          <p className={styles.text}>アイコンから開くと、毎朝のニュースにすぐ届きます。</p>
          <ol className={styles.steps}>
            {HOME_SCREEN_STEPS[platform].map((step, index) => (
              <li key={step.text} className={styles.step}>
                <span className={styles.number} aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className={styles.stepText}>{step.text}</span>
                {step.icon !== undefined ? <Icon name={step.icon} className={styles.icon} /> : null}
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  )
}
