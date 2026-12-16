// 認証アプリの登録の QR コード(詳細設計 9.3)。Supabase の Auth が返す SVG の文字列を、そのまま画面に入れずに、
// 黒い四角の位置(数値)だけを取り出して、画面の側で描き直す。
//
// 理由:SVG をそのまま描くと、中の要素・属性(スクリプトや外部の参照)まで画面に入りうる。また data: の画像にすると
// CSP の img-src を広げる必要がある。数値だけを取り出せば、どちらも要らない。
// 形は Supabase の Auth(goqrsvg)の出力:<svg width=W height=W> の中に、1マスごとの <rect x y width height style="fill:black…">。

export interface QrPath {
  /** 全体の一辺(周りの余白を含む) */
  size: number
  /** 黒いマスを並べた path の d(数値と M・h・v・z だけ) */
  path: string
}

const DATA_PREFIX = /^data:image\/svg\+xml;utf-8,/
const MAX_SIZE = 2000
const MAX_RECTS = 20000

function intOf(value: string | null): number | null {
  if (value === null || !/^\d{1,4}$/.test(value)) return null
  return Number(value)
}

/** 読めない形なら null(そのときは秘密の文字列だけで登録する) */
export function qrPathOf(qrCode: string | null | undefined): QrPath | null {
  if (typeof qrCode !== 'string' || qrCode === '' || typeof DOMParser === 'undefined') return null
  // 頭の data: の部分・XML 宣言・コメントは捨て、<svg から読む(版によって頭に付くものが違っても読めるように)。
  // URL の形に符号化された文字列(%3Csvg…)なら戻してから読む
  let raw = qrCode.replace(DATA_PREFIX, '')
  if (!raw.includes('<svg') && /%3Csvg/i.test(raw)) {
    try {
      raw = decodeURIComponent(raw)
    } catch {
      return null
    }
  }
  const at = raw.indexOf('<svg')
  if (at < 0) return null
  const text = raw.slice(at)
  let doc: Document
  try {
    // 例外:画面に差し込まない別の文書として解析し、rect の数値だけを取り出す(ESLint の HTML 解析の禁止の対象外)
    // eslint-disable-next-line no-restricted-syntax
    doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  } catch {
    return null
  }
  const root = doc.documentElement
  if (root.localName !== 'svg' || doc.getElementsByTagName('parsererror').length > 0) return null
  const size = intOf(root.getAttribute('width'))
  if (size === null || size === 0 || size > MAX_SIZE || intOf(root.getAttribute('height')) !== size) return null
  const parts: string[] = []
  const rects = root.getElementsByTagName('rect')
  if (rects.length > MAX_RECTS) return null
  for (const rect of Array.from(rects)) {
    const style = (rect.getAttribute('style') ?? '').replace(/\s/g, '').toLowerCase()
    if (!style.includes('fill:black')) continue
    const x = intOf(rect.getAttribute('x'))
    const y = intOf(rect.getAttribute('y'))
    const w = intOf(rect.getAttribute('width'))
    const h = intOf(rect.getAttribute('height'))
    if (x === null || y === null || w === null || h === null || x + w > size || y + h > size) return null
    parts.push(`M${x} ${y}h${w}v${h}h-${w}z`)
  }
  return parts.length === 0 ? null : { size, path: parts.join('') }
}
