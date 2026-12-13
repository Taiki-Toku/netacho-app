// 招待(オーナーだけ。docs/design-review/2026-12-13-invite.md):1人に1枚の招待 QR を作り、一覧で状態を見て、未使用なら取り消す。
// 入った人の一覧と「外す」もここ。DB の関数がオーナーかつ aal2 を確かめるので、画面の出し分けは見やすさのためだけ。
// 招待のコードは作ったときに1回だけ受け取り、この画面の state にだけ置く(保存しない・ログに出さない)
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { InviteRow, InvitesApi, MemberRow } from '../../data/backend.ts'
import { inviteQrOf } from '../../lib/inviteQr.ts'
import type { QrPath } from '../../lib/qrSvg.ts'
import pageStyles from '../../components/page.module.css'
import securityStyles from '../security/security.module.css'
import styles from './InvitesScreen.module.css'

const NOTE_MAX = 40

const STATUS_LABEL: Record<InviteRow['status'], string> = {
  unused: '未使用',
  used: '使用済み',
  expired: '期限切れ',
  revoked: '取り消し',
}

/** 2026-12-16T00:00:00Z → 12/16 09:00(日本時間) */
export function shortTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
}

/** 失敗の文。権限の失敗(42501)は、2段階認証が要ることを伝える */
function failureText(error: unknown): string {
  const text = error instanceof Error ? error.message : ''
  if (text.includes('42501')) return '招待を使うには、認証アプリを登録し、ログインのときに確認コードを入力してください。'
  return '処理できませんでした。しばらく待ってから、もう一度試してください。'
}

export function InvitesScreen({ invites, origin = window.location.origin }: { invites: InvitesApi; origin?: string }) {
  const [rows, setRows] = useState<InviteRow[] | null>(null)
  const [members, setMembers] = useState<MemberRow[] | null>(null)
  const [note, setNote] = useState('')
  const [created, setCreated] = useState<{ url: string; qr: QrPath; note: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  // コピーの結果はボタンの文字でも知らせる(下の知らせの欄は、スマホでは画面の外になりやすいため)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => {
      setCopied(false)
    }, 3000)
    return () => {
      window.clearTimeout(timer)
    }
  }, [copied])

  const load = useCallback(async () => {
    try {
      const [list, people] = await Promise.all([invites.list(), invites.members()])
      setRows(list)
      setMembers(people)
    } catch (error: unknown) {
      setRows([])
      setMembers([])
      setNotice(failureText(error))
    }
  }, [invites])

  useEffect(() => {
    let alive = true
    Promise.all([invites.list(), invites.members()]).then(
      ([list, people]) => {
        if (!alive) return
        setRows(list)
        setMembers(people)
      },
      (error: unknown) => {
        if (!alive) return
        setRows([])
        setMembers([])
        setNotice(failureText(error))
      },
    )
    return () => {
      alive = false
    }
  }, [invites])

  async function create(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      const trimmed = note.trim().slice(0, NOTE_MAX)
      const code = await invites.create(trimmed)
      const url = `${origin}/#/invite/${code}`
      setCreated({ url, qr: inviteQrOf(url), note: trimmed })
      setNote('')
      await load()
    } catch (error: unknown) {
      setNotice(failureText(error))
    } finally {
      setBusy(false)
    }
  }

  async function copy(url: string) {
    try {
      if (typeof navigator.clipboard?.writeText !== 'function') throw new Error('no clipboard')
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setNotice('招待のリンクをコピーしました。相手にだけ送ってください。')
    } catch {
      setCopied(false)
      setNotice('コピーできませんでした。QR コードを読み取ってもらってください。')
    }
  }

  async function revoke(row: InviteRow) {
    if (busy || !window.confirm(`${row.note === '' ? 'この招待' : `「${row.note}」への招待`}を取り消しますか?`)) return
    setBusy(true)
    try {
      const done = await invites.revoke(row.id)
      setNotice(done ? '招待を取り消しました。' : 'この招待はもう取り消せません。')
      await load()
    } catch (error: unknown) {
      setNotice(failureText(error))
    } finally {
      setBusy(false)
    }
  }

  async function remove(member: MemberRow) {
    const label = member.account ?? 'この利用者'
    if (busy || !window.confirm(`${label} を外しますか?アカウントと保存した記事が消え、すぐにログインできなくなります。元に戻せません。`)) return
    setBusy(true)
    try {
      const done = await invites.remove(member.userId)
      setNotice(done ? `${label} を外しました。` : '外せませんでした。')
      await load()
    } catch (error: unknown) {
      setNotice(failureText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="invites-title">
      <h1 id="invites-title" className={pageStyles.heading} tabIndex={-1}>
        招待
      </h1>
      <p className={securityStyles.lead}>1人に1枚の QR コードを作って渡します。1回だけ使え、72時間で使えなくなります。</p>

      {created === null ? (
        <form className={securityStyles.card} onSubmit={(event) => void create(event)}>
          <div className={securityStyles.field}>
            <label className={securityStyles.label} htmlFor="invite-note">
              相手のメモ
            </label>
            <input
              id="invite-note"
              className={securityStyles.input}
              type="text"
              maxLength={NOTE_MAX}
              placeholder="山田さん"
              value={note}
              onChange={(event) => {
                setNote(event.target.value)
              }}
            />
            <p className={securityStyles.hint}>一覧で見分けるためのメモです。相手には表示されません。</p>
          </div>
          <div className={securityStyles.actions}>
            <button type="submit" className={securityStyles.primary} disabled={busy}>
              招待を作る
            </button>
          </div>
        </form>
      ) : (
        <div className={securityStyles.card}>
          <p className={securityStyles.cardLabel}>{created.note === '' ? 'INVITE' : `INVITE / ${created.note}`}</p>
          <div className={securityStyles.connect}>
            <svg
              className={securityStyles.qr}
              role="img"
              aria-label="招待の QR コード"
              viewBox={`0 0 ${created.qr.size} ${created.qr.size}`}
              shapeRendering="crispEdges"
            >
              <rect className={securityStyles.qrLight} width={created.qr.size} height={created.qr.size} />
              <path className={securityStyles.qrDark} d={created.qr.path} />
            </svg>
            <div>
              <p className={securityStyles.connectTitle}>相手のスマホのカメラで読み取ってもらう</p>
              <p className={securityStyles.text}>この QR コードは今だけ表示されます。閉じると出し直せないので、もう一度作ってください。写真で送ると、受け取った人なら誰でも1回使えます。</p>
              <div>
                <button type="button" className={`${securityStyles.secondary} ${securityStyles.copy}`} onClick={() => void copy(created.url)}>
                  {copied ? 'コピーしました' : 'リンクをコピー'}
                </button>
              </div>
            </div>
          </div>
          <div className={securityStyles.actions}>
            <button
              type="button"
              className={securityStyles.primary}
              onClick={() => {
                setCreated(null)
              }}
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      <div className={securityStyles.sections}>
        <section className={securityStyles.section} aria-labelledby="invites-list">
          <h2 id="invites-list" className={securityStyles.title}>
            作った招待
          </h2>
          {rows === null ? (
            <p className={securityStyles.text}>読み込んでいます…</p>
          ) : rows.length === 0 ? (
            <p className={securityStyles.text}>まだありません。</p>
          ) : (
            <ul className={styles.list} aria-label="作った招待">
              {rows.map((row) => (
                <li key={row.id} className={styles.row}>
                  <span className={styles.main}>
                    <span className={styles.name}>{row.note === '' ? 'メモなし' : row.note}</span>
                    <span className={styles.meta}>
                      {row.status === 'used' && row.account !== null ? `${STATUS_LABEL.used}:${row.account}` : STATUS_LABEL[row.status]}
                      {row.status === 'unused' ? ` ・ ${shortTime(row.expiresAt)} まで` : ''}
                    </span>
                  </span>
                  {row.status === 'unused' ? (
                    <button type="button" className={pageStyles.textLink} disabled={busy} onClick={() => void revoke(row)}>
                      取り消す
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={securityStyles.section} aria-labelledby="invites-members">
          <h2 id="invites-members" className={securityStyles.title}>
            利用者
          </h2>
          {members === null ? (
            <p className={securityStyles.text}>読み込んでいます…</p>
          ) : (
            <ul className={styles.list} aria-label="利用者">
              {members.map((member) => (
                <li key={member.userId} className={styles.row}>
                  <span className={styles.main}>
                    <span className={styles.name}>{member.isOwner ? 'あなた' : (member.account ?? '名前なし')}</span>
                    <span className={styles.meta}>{member.isOwner ? 'オーナー' : `${shortTime(member.joinedAt)} から`}</span>
                  </span>
                  {member.isOwner ? null : (
                    <button type="button" className={pageStyles.textLink} disabled={busy} onClick={() => void remove(member)}>
                      外す
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <p className={securityStyles.status} aria-live="polite">
        {notice}
      </p>
    </section>
  )
}
