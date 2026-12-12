// 画面の幅の区切り(ブレークポイント)を1か所にまとめる(design_spec 1-3、課題 K-059)。
// CSS の変数は @media の条件に使えないため、CSS には名前だけを書き(例:@media (--bp-mobile))、
// ビルドのときに vite.config.ts の PostCSS の処理(customMediaPlugin)が下の値へ置き換える。
// 画面の部品(useMediaQuery)も同じ値をここから読む。
// このファイルは vite.config.ts から読み込むので、ci.yml の workflow-guard の対象。

/** 名前 → メディアクエリ。値を変えるときは、design_spec 2 章の骨組みの表もそろえる */
export const CUSTOM_MEDIA = {
  /** 767px 以下:スマホ(上のバー 60px、ジャンルのタブ、下のメニュー) */
  '--bp-mobile': '(max-width: 767px)',
  /** 1100px 以下:右の列を隠し、中央に脆弱性ウォッチの帯を出す */
  '--bp-no-rail': '(max-width: 1100px)',
} as const

export type CustomMediaName = keyof typeof CUSTOM_MEDIA

// @media の条件の中の「(--名前)」。書き間違い(大文字・_ など)も拾い、知らない名前としてビルドを止める
const NAME_IN_PARAMS = /\(\s*(--[^\s)]+)\s*\)/g

function isCustomMediaName(name: string): name is CustomMediaName {
  return Object.hasOwn(CUSTOM_MEDIA, name)
}

/**
 * @media の条件の「(--名前)」を値に置き換える。知らない名前はビルドを止める
 * (置き換え漏れの条件はブラウザーで常に外れ、気づかないまま画面が崩れるため)
 */
export function expandCustomMedia(params: string): string {
  return params.replace(NAME_IN_PARAMS, (_whole, name: string) => {
    if (!isCustomMediaName(name)) throw new Error(`知らないブレークポイントの名前: ${name}`)
    return CUSTOM_MEDIA[name]
  })
}

/** PostCSS の処理(Vite の css.postcss.plugins に渡す)。@media の条件だけを書き換え、ほかは触らない */
export const customMediaPlugin = {
  postcssPlugin: 'netacho-custom-media',
  AtRule: {
    media(atRule: { params: string }) {
      atRule.params = expandCustomMedia(atRule.params)
    },
  },
}
