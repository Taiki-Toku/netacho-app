import { describe, expect, it } from 'vitest'
import type { Genre } from '../data/types.ts'
import { neighborTabs } from './GenreTabs.tsx'

const genres: Genre[] = [
  { id: 'work', label: '仕事・自動化', sortOrder: 1 },
  { id: 'agent', label: 'エージェント', sortOrder: 2 },
]

describe('TST-TAB-04 neighborTabs(K-082)', () => {
  it('トップの次は最初のジャンル。前は無い', () => {
    expect(neighborTabs({ name: 'home' }, genres)).toEqual({ prev: null, next: { name: 'genre', id: 'work', kind: 'all' } })
  })

  it('ジャンルの前後。絞り込み(kind)が付いていても同じジャンルとみなす', () => {
    expect(neighborTabs({ name: 'genre', id: 'work', kind: 'release' }, genres)).toEqual({
      prev: { name: 'home' },
      next: { name: 'genre', id: 'agent', kind: 'all' },
    })
  })

  it('最後のジャンルの次は無い', () => {
    expect(neighborTabs({ name: 'genre', id: 'agent', kind: 'all' }, genres).next).toBeNull()
  })

  it('タブの画面でなければ、どちらにも移らない', () => {
    expect(neighborTabs({ name: 'saved' }, genres)).toEqual({ prev: null, next: null })
  })
})
