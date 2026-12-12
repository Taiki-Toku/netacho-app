import { describe, expect, it } from 'vitest'
import { DISPLAY_NAME_MAX, displayNameOf, normalizeDisplayName } from './displayName.ts'

describe('表示名', () => {
  it('前後の空白を除く。空・空白だけは未設定(null)', () => {
    expect(normalizeDisplayName('  Ast  ')).toBe('Ast')
    expect(normalizeDisplayName('')).toBeNull()
    expect(normalizeDisplayName('   ')).toBeNull()
  })

  it(`${DISPLAY_NAME_MAX} 文字までは通し、超えると未設定。絵文字などは 1 文字に数える`, () => {
    expect(normalizeDisplayName('あ'.repeat(DISPLAY_NAME_MAX))).toBe('あ'.repeat(DISPLAY_NAME_MAX))
    expect(normalizeDisplayName('あ'.repeat(DISPLAY_NAME_MAX + 1))).toBeNull()
    expect(normalizeDisplayName('𠮷'.repeat(DISPLAY_NAME_MAX))).toBe('𠮷'.repeat(DISPLAY_NAME_MAX))
  })

  it('user_metadata の形が違えば未設定。HTML は文字のまま返す(画面では文字として出す)', () => {
    expect(displayNameOf(undefined)).toBeNull()
    expect(displayNameOf(null)).toBeNull()
    expect(displayNameOf({})).toBeNull()
    expect(displayNameOf({ display_name: 42 })).toBeNull()
    expect(displayNameOf({ display_name: ['a'] })).toBeNull()
    expect(displayNameOf({ display_name: '<b>名前</b>' })).toBe('<b>名前</b>')
  })
})
