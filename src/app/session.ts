// ログイン中のアカウント(メールアドレスとログアウトの関数)を画面に配る。
// Supabase モードでログインしているときだけ値があり、それ以外(見本のデータ)は null(ログアウトのボタンを出さない)
import { createContext, useContext } from 'react'
import type { AuthApi, InvitesApi } from '../data/backend.ts'

export interface Account {
  /** ログイン中の人のメールアドレス。セッションに無ければ null */
  email: string | null
  /** 表示名(未設定なら null)。本人が書き換えられる値なので、文字として出すだけに使う */
  displayName: string | null
  signOut: () => void
  /** パスワードと認証アプリの設定(設定の画面の「ログインの方法」。詳細設計 9.3) */
  auth: AuthApi
  /** 招待と利用者の管理。オーナーのときだけ値がある(画面の出し分け用。権限は DB が確かめる) */
  invites: InvitesApi | null
}

export const AccountContext = createContext<Account | null>(null)

export function useAccount(): Account | null {
  return useContext(AccountContext)
}
