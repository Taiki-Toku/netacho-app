import { describe, expect, it } from 'vitest'
import { aalOf, sessionStatus, statusFromServer } from './sessionStatus.ts'

function token(payload: object): string {
  const body = btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `e30.${body}.sig`
}

describe('sessionStatus(詳細設計 9.3)', () => {
  it('セッションが無ければログアウト', () => {
    expect(sessionStatus(null)).toBe('signed-out')
  })

  it('要素が無ければ aal1 でもログイン済み', () => {
    expect(sessionStatus({ access_token: token({ aal: 'aal1' }), user: { factors: [] } })).toBe('signed-in')
    expect(sessionStatus({ access_token: token({ aal: 'aal1' }), user: {} })).toBe('signed-in')
  })

  it('verified の要素があり aal1 なら2段目待ち、aal2 ならログイン済み', () => {
    const user = { factors: [{ status: 'verified' }] }
    expect(sessionStatus({ access_token: token({ aal: 'aal1' }), user })).toBe('needs-second-step')
    expect(sessionStatus({ access_token: token({ aal: 'aal2' }), user })).toBe('signed-in')
  })

  it('unverified の要素だけなら aal1 でもログイン済み(登録の途中)', () => {
    expect(sessionStatus({ access_token: token({ aal: 'aal1' }), user: { factors: [{ status: 'unverified' }] } })).toBe('signed-in')
  })

  it('JWT が読めないときは aal2 とみなさない(2段目待ち)', () => {
    const user = { factors: [{ status: 'verified' }] }
    expect(sessionStatus({ access_token: 'broken', user })).toBe('needs-second-step')
    expect(aalOf('a.!!!.c')).toBeNull()
    expect(aalOf(token({ aal: 2 }))).toBeNull()
  })

  it('TST-AUTH2-05 ログインの直後で user.factors が空でも、Auth から読み直した要素で2段目待ちにする', async () => {
    const session = { access_token: token({ aal: 'aal1' }), user: {} }
    const fromServer = { factors: [{ status: 'verified' }] }
    await expect(statusFromServer(session, () => Promise.resolve({ data: { user: fromServer }, error: null }))).resolves.toBe('needs-second-step')
    await expect(statusFromServer(session, () => Promise.resolve({ data: { user: {} }, error: null }))).resolves.toBe('signed-in')
  })

  it('読み直しに失敗したら、安全な側(2段目待ち)に倒す', async () => {
    const session = { access_token: token({ aal: 'aal1' }), user: { factors: [{ status: 'verified' }] } }
    await expect(statusFromServer(session, () => Promise.resolve({ data: { user: null }, error: new Error('x') }))).resolves.toBe('needs-second-step')
    await expect(statusFromServer({ ...session, user: {} }, () => Promise.reject(new Error('offline')))).resolves.toBe('needs-second-step')
  })
})
