import { describe, expect, it } from 'vitest'
import { aalOf, sessionStatus } from './sessionStatus.ts'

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
})
