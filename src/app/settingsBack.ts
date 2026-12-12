// 設定・アカウント・使い方の「戻る」(3つの画面で共通)。
// 開く前に見ていた画面が分かるときは履歴を1つ戻る(ブラウザーの戻ると同じ。履歴に積まないので、その後の「戻る」も自然に続く)。
// 分からないとき(直接開いた・ブックマークから開いた)はトップへのふつうのリンク
import type { MouseEvent } from 'react'
import { hrefFor, settingsOrigin } from './router.ts'

export function settingsBack(): { href: string; onClick: (event: MouseEvent<HTMLAnchorElement>) => void } {
  const origin = settingsOrigin()
  return {
    href: hrefFor(origin ?? { name: 'home' }),
    onClick(event) {
      // 新しいタブで開く操作(修飾キー・中ボタン)は、ふつうのリンクのまま
      if (origin === null || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      window.history.back()
    },
  }
}
