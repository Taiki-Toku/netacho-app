import { describe, expect, it } from 'vitest'
import { accountNameOf, loginEmailOf } from './loginId.ts'
import { inviteQrOf } from './inviteQr.ts'

describe('アカウント名とメールアドレス', () => {
  it('@ があればメールアドレスのまま、無ければ小文字にして内部の形にする', () => {
    expect(loginEmailOf(' owner@example.com ')).toBe('owner@example.com')
    expect(loginEmailOf(' Taro_1 ')).toBe('taro_1@nodal.invalid')
  })
  it('内部の形のときだけアカウント名を返す', () => {
    expect(accountNameOf('taro_1@nodal.invalid')).toBe('taro_1')
    expect(accountNameOf('owner@example.com')).toBeNull()
    expect(accountNameOf('a@nodal.invalid')).toBeNull()
    expect(accountNameOf(null)).toBeNull()
  })
})

describe('招待の QR', () => {
  it('周りに4マスの余白を付け、黒いマスを数値の path にする', () => {
    const qr = inviteQrOf(`https://example.com/#/invite/${'a'.repeat(64)}`)
    expect((qr.size - 8 - 17) % 4).toBe(0)
    expect(qr.path).toMatch(/^(M\d+ \d+h1v1h-1z)+$/)
    // 左上の位置合わせの角(7×7)の左上のマスは黒
    expect(qr.path.startsWith('M4 4h1v1h-1z')).toBe(true)
  })
})
