// 上のバーのアカウントのメニュー(ログイン中だけ。Supabase・GitHub などの右上のアカウントのメニューと同じ形)。
// ボタンで開く一覧:ログイン中のメールアドレス、Account(プロフィールとセキュリティ)、About(このアプリについて。#/settings)、Weekly digest、Sign out、版。
// Saved は下のナビ(スマホ)と左の列(PC)にあるので置かない(2026-12-12 Codex とのデザイン会議)。
// 項目の名前は英語(2026-12-12 オーナー)。
// 開閉はボタンの aria-expanded で伝える(ナビゲーションの一覧なので role="menu" は使わない)。
// Esc・外を押す・項目を選ぶ・画面が変わると閉じる。Esc で閉じたときはボタンに戻る
import { useEffect, useId, useRef, useState } from 'react'
import type { Route } from '../app/router.ts'
import { hrefFor } from '../app/router.ts'
import type { Account } from '../app/session.ts'
import { Icon, type IconName } from './Icon.tsx'
import styles from './AccountMenu.module.css'
import { accountNameOf } from '../lib/loginId.ts'

interface AccountMenuProps {
  account: Account
  route: Route
}

export function AccountMenu({ account, route }: AccountMenuProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const routeKey = hrefFor(route)

  // 画面が変わったら閉じる(項目のリンク・ブラウザーの戻る)。描画の中で前の画面と比べる(React の推奨の形)
  const [openedOn, setOpenedOn] = useState(routeKey)
  if (openedOn !== routeKey) {
    setOpenedOn(routeKey)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    function onPointer(event: PointerEvent) {
      if (event.target instanceof Node && rootRef.current?.contains(event.target) !== true) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      // フォーカスがメニューの中にあるときだけボタンへ戻す(さがすの欄などの Esc を横取りしない)
      if (rootRef.current?.contains(document.activeElement) === true) buttonRef.current?.focus()
    }
    // Tab でメニューの外へ出たら閉じる
    function onFocusOut(event: FocusEvent) {
      if (event.relatedTarget instanceof Node && rootRef.current?.contains(event.relatedTarget) !== true) setOpen(false)
    }
    const root = rootRef.current
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    root?.addEventListener('focusout', onFocusOut)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
      root?.removeEventListener('focusout', onFocusOut)
    }
  }, [open])

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.button}
        aria-label="アカウント"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        data-account-menu=""
        data-current={route.name === 'settings' || route.name === 'account' ? 'true' : undefined}
        onClick={() => {
          setOpen((value) => !value)
        }}
      >
        <Icon name="account" />
      </button>
      {open ? (
        <div id={panelId} className={styles.panel}>
          {/* 表示名があれば Google・GitHub と同じく名前(太字)+メール(小さく)の2行。無ければ今までどおりメールだけ */}
          <div className={styles.head}>
            {account.displayName !== null ? (
              <>
                <p className={styles.name}>{account.displayName}</p>
                <p className={styles.subEmail}>{accountNameOf(account.email) ?? account.email ?? '—'}</p>
              </>
            ) : (
              <>
                <p className={styles.caption}>Signed in as</p>
                <p className={styles.email}>{accountNameOf(account.email) ?? account.email ?? '—'}</p>
              </>
            )}
          </div>
          <ul className={styles.list}>
            <MenuLink href={hrefFor({ name: 'account', page: 'profile' })} icon="account" label="Account" />
            <MenuLink href={hrefFor({ name: 'settings' })} icon="gear" label="About" />
            <MenuLink href={hrefFor({ name: 'help' })} icon="help" label="Help" />
          </ul>
          <ul className={styles.list}>
            <MenuLink href={hrefFor({ name: 'weekly', end: null })} icon="calendar" label="Weekly digest" />
          </ul>
          <div className={styles.list}>
            <button
              type="button"
              className={styles.item}
              onClick={() => {
                setOpen(false)
                account.signOut()
              }}
            >
              Sign out
            </button>
          </div>
          <p className={styles.version}>NODAL {__APP_COMMIT__}</p>
        </div>
      ) : null}
    </div>
  )
}

function MenuLink({ href, icon, label }: { href: string; icon: IconName; label: string }) {
  return (
    <li>
      <a className={styles.item} href={href}>
        <Icon name={icon} />
        {label}
      </a>
    </li>
  )
}
