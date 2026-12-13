// 招待の QR コード。uqr で符号化し、黒いマスの位置だけを path にして画面の側で描く(認証アプリの QR と同じ描き方。lib/qrSvg.ts)。
// SVG の文字列を画面に入れない(dangerouslySetInnerHTML を使わない)ので、CSP を広げなくてよい
import { encode } from 'uqr'
import type { QrPath } from './qrSvg.ts'

/** 周りの余白(マスの数)。QR の決まりでは4マス */
const BORDER = 4

export function inviteQrOf(text: string): QrPath {
  const { data, size } = encode(text, { ecc: 'M', border: 0 })
  const parts: string[] = []
  for (let y = 0; y < size; y++) {
    const row = data[y] ?? []
    for (let x = 0; x < size; x++) {
      if (row[x] === true) parts.push(`M${x + BORDER} ${y + BORDER}h1v1h-1z`)
    }
  }
  return { size: size + BORDER * 2, path: parts.join('') }
}
