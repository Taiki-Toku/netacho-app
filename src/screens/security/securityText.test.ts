// ログインとセキュリティの画面の共通の文言の試験(詳細設計 9.3)
import { describe, expect, it } from 'vitest'
import type { AuthFailure } from '../../data/backend.ts'
import { digitsOnly, failureText, groupKey } from './securityText.ts'

// AuthFailure のすべての値。型に値が増えたら、ここで型の検査が落ちる(satisfies と下の網羅の確認)
const REASONS = {
  'invalid-code': true,
  'invalid-credentials': true,
  'weak-password': true,
  'wrong-current-password': true,
  'reauth-needed': true,
  'needs-aal2': true,
  'session-expired': true,
  'rate-limit': true,
  network: true,
  'not-allowed': true,
  unknown: true,
} satisfies Record<AuthFailure, true>

describe('failureText', () => {
  it('どの理由にも文言があり、理由ごとの文言は空でない', () => {
    for (const reason of Object.keys(REASONS) as AuthFailure[]) {
      expect(failureText({ ok: false, reason }).length).toBeGreaterThan(0)
    }
  })

  it('理由が分からないときは、検査を通った記号をエラーコードとして添え、無ければ「なし」', () => {
    expect(failureText({ ok: false, reason: 'unknown', code: 'unexpected_failure' })).toContain('エラーコード unexpected_failure')
    expect(failureText({ ok: false, reason: 'not-allowed' })).toContain('エラーコード なし')
    // ログイン ID かパスワードの誤りと、登録が無いことを区別しない(どちらの文言も同じ)
    expect(failureText({ ok: false, reason: 'invalid-credentials', code: 'x' })).toBe(failureText({ ok: false, reason: 'not-allowed', code: 'x' }))
  })

  it('理由が分かるときは、code を文言に出さない', () => {
    for (const reason of Object.keys(REASONS) as AuthFailure[]) {
      if (reason === 'invalid-credentials' || reason === 'not-allowed' || reason === 'unknown') continue
      expect(failureText({ ok: false, reason, code: 'secret_like_code' })).not.toContain('secret_like_code')
    }
  })
})

describe('digitsOnly・groupKey', () => {
  it('全角の数字も半角にし、数字だけを6桁まで残す', () => {
    expect(digitsOnly('１２３ ４５６７')).toBe('123456')
    expect(digitsOnly('a1-2b')).toBe('12')
    expect(digitsOnly('')).toBe('')
  })

  it('セットアップキーを4文字ずつに区切る。空はそのまま', () => {
    expect(groupKey('ABCDEFGHIJ')).toBe('ABCD EFGH IJ')
    expect(groupKey('')).toBe('')
  })
})
