// 画面で使うアイコン。絵文字は使わず、線の太さをそろえた SVG を自前で持つ(形は docs/design_reference/nodal-prototype.html から)
import type { SVGProps } from 'react'
import styles from './Icon.module.css'

export type IconName = 'search' | 'back' | 'forward' | 'bookmark' | 'home' | 'feed' | 'shield' | 'close' | 'up' | 'gear' | 'calendar' | 'account' | 'share' | 'plusSquare' | 'help'

const PATHS: Record<IconName, string> = {
  // さがす:虫めがね
  search: 'M17.6 10.8a6.8 6.8 0 1 1-13.6 0 6.8 6.8 0 0 1 13.6 0Zm-1.6 5.2 5 5',
  // 戻る:左向きの山形
  back: 'm15 18-6-6 6-6',
  forward: 'm9 18 6-6-6-6',
  // 保存:しおり
  bookmark: 'M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4Z',
  // ホーム:家
  home: 'm3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1Z',
  // 公式情報:配信(RSS)の弧
  feed: 'M5 5a14 14 0 0 1 14 14M5 11a8 8 0 0 1 8 8M7.5 18a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
  // 脆弱性:盾
  shield: 'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z',
  // 閉じる
  close: 'M6 6l12 12M18 6 6 18',
  // 先頭へ戻る:上向きの山形(「戻る」を回したもの)
  up: 'm6 15 6-6 6 6',
  // 設定:歯車(6つの大きな歯と、中の丸。20px でも潰れない粗さ。2026-12-13 デザイン会議)
  gear: 'M10.08 4.85L10.47 2.32L13.53 2.32L13.92 4.85L17.23 6.77L19.62 5.83L21.15 8.49L19.15 10.08L19.15 13.92L21.15 15.51L19.62 18.17L17.23 17.23L13.92 19.15L13.53 21.68L10.47 21.68L10.08 19.15L6.77 17.23L4.38 18.17L2.85 15.51L4.85 13.92L4.85 10.08L2.85 8.49L4.38 5.83L6.77 6.77ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  // アカウント:頭と肩
  account: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 8 0 0 1 16 0',
  // バックナンバー:暦(枠と上の綴じ目、日付の区切りの線)
  calendar: 'M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm-1 5h16M8 3v4m8-4v4',
  // 共有:iPhone の Safari の共有のボタン(上向きの矢印と、開いた箱)
  share: 'M12 15V3m-4 4 4-4 4 4M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2',
  // ホーム画面に追加:角の丸い四角に十字(共有のメニューの「ホーム画面に追加」の絵)
  plusSquare: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm7 4v8m-4-4h8',
  // 使い方:丸の中の疑問符
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6m0 3v.01',
}

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName
  /** 塗りつぶす(保存済みのしおりなど) */
  filled?: boolean
}

export function Icon({ name, filled = false, className, ...rest }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={[styles.icon, filled ? styles.filled : '', className ?? ''].filter(Boolean).join(' ')}
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
