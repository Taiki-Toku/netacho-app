// 表示名(アカウント名)。Supabase Auth の user_metadata.display_name に置く(2026-12-13 デザイン会議 PR 88 の論点7)。
// user_metadata は本人が書き換えられる値なので、画面に文字として出すだけに使い、権限の判断には使わない。
// 読むときも書くときも、この関数で形をそろえる(文字列でない・空・長すぎる値は「未設定」)

/** 表示名の最大の長さ(前後の空白を除いた文字数) */
export const DISPLAY_NAME_MAX = 40

/** 入力や user_metadata の値を表示名にする。文字列でない・空・DISPLAY_NAME_MAX を超える値は null(未設定) */
export function normalizeDisplayName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '' || [...trimmed].length > DISPLAY_NAME_MAX) return null
  return trimmed
}

/** user_metadata(形の分からない外からの値)から表示名を読む */
export function displayNameOf(metadata: unknown): string | null {
  if (typeof metadata !== 'object' || metadata === null) return null
  return normalizeDisplayName((metadata as { display_name?: unknown }).display_name)
}
