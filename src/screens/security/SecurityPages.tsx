// 設定の中のページ(ログインとセキュリティ・パスワードの再設定・認証アプリの登録)を出し分ける。ログインしていなければ設定のトップ
import type { ReactNode } from 'react'
import type { SettingsPage } from '../../app/router.ts'
import { useAccount } from '../../app/session.ts'
import { AuthenticatorScreen } from './AuthenticatorScreen.tsx'
import { PasswordScreen } from './PasswordScreen.tsx'
import { SecurityScreen } from './SecurityScreen.tsx'

export function SecurityPages({ page, fallback }: { page: SettingsPage; fallback: ReactNode }) {
  const account = useAccount()
  if (account === null) return fallback
  switch (page) {
    case 'security':
      return <SecurityScreen auth={account.auth} />
    case 'password':
      return <PasswordScreen auth={account.auth} email={account.email} />
    case 'authenticator':
      return <AuthenticatorScreen auth={account.auth} />
  }
}
