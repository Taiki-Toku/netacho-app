// 記事の画像。URL が安全(imageHref)で読み込めたときだけ出す。
// 無い・危ない・読み込みに失敗したときは、呼ぶ側が画像の場所ごと出さず、文字だけにする(仕様 5 章)。
// 代わりの絵(ジャンルの画像)は出さない(2026-12-13 オーナー決定、デザイン会議 PR 88 の案D)
import { useState } from 'react'
import { imageHref } from '../lib/safeUrl.ts'
import styles from './Thumb.module.css'

/** いま出す画像。shown が false なら、呼ぶ側は画像の場所を取らない */
export interface ThumbState {
  shown: boolean
  src: string | null
  /** 読み込みに失敗したとき(Thumb から呼ぶ)。以後は出さない */
  onFail: () => void
}

interface ThumbProps {
  thumb: ThumbState
  /** 先頭の大きな画像は lazy にしない(画面に入った時点で読むため) */
  eager?: boolean
}

// img の width / height は比率の手がかり(枠の大きさは CSS で決める)。見本の画像と同じ 780×460
const WIDTH = 780
const HEIGHT = 460

/** 出す画像を決める。url は外から来た画像の URL(無いこともある) */
export function useThumb(url: string | undefined): ThumbState {
  const [failed, setFailed] = useState(false)
  const href = url === undefined ? null : imageHref(url)
  if (href !== null && !failed) {
    return { shown: true, src: href, onFail: () => setFailed(true) }
  }
  return { shown: false, src: null, onFail: () => undefined }
}

export function Thumb({ thumb, eager = false }: ThumbProps) {
  if (thumb.src === null) return null
  const image = (
    <img
      // 画像が替わったら別の img として作り直す(前の画像の読み込みの結果を持ち越さない)
      key={thumb.src}
      className={styles.image}
      src={thumb.src}
      alt=""
      width={WIDTH}
      height={HEIGHT}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      // 外部の画像の配信元に、このアプリの URL(Referer)を渡さない
      referrerPolicy="no-referrer"
      onError={thumb.onFail}
    />
  )
  return image
}
