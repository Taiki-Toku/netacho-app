import { describe, expect, it } from 'vitest'
import { CUSTOM_MEDIA, expandCustomMedia } from './customMedia.ts'

describe('expandCustomMedia(K-059 ブレークポイント)', () => {
  it('名前を値に置き換える', () => {
    expect(expandCustomMedia('(--bp-mobile)')).toBe('(max-width: 767px)')
    expect(expandCustomMedia('(--bp-no-rail)')).toBe('(max-width: 1100px)')
  })

  it('ほかの条件と組み合わせた形も置き換える', () => {
    expect(expandCustomMedia('(prefers-reduced-motion: reduce) and (--bp-mobile)')).toBe(
      '(prefers-reduced-motion: reduce) and (max-width: 767px)',
    )
    expect(expandCustomMedia('(--bp-mobile), (pointer: coarse)')).toBe('(max-width: 767px), (pointer: coarse)')
  })

  it('名前の無い条件はそのまま', () => {
    expect(expandCustomMedia('(hover: hover)')).toBe('(hover: hover)')
  })

  it('知らない名前はビルドを止める', () => {
    expect(() => expandCustomMedia('(--bp-tablet)')).toThrow('--bp-tablet')
    expect(() => expandCustomMedia('(--constructor)')).toThrow()
    expect(() => expandCustomMedia('(--BP-mobile)')).toThrow()
    expect(() => expandCustomMedia('(--bp_mobile)')).toThrow()
  })

  it('値は design_spec 2 章の区切りと同じ', () => {
    expect(CUSTOM_MEDIA['--bp-mobile']).toBe('(max-width: 767px)')
    expect(CUSTOM_MEDIA['--bp-no-rail']).toBe('(max-width: 1100px)')
  })
})
