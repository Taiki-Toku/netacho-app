import { describe, expect, it } from 'vitest'
import { rowsToInvites, rowsToMembers } from './supabaseBackend.ts'

describe('招待・利用者の行の検査(外から来たデータとして扱う)', () => {
  it('形の合う行だけを通し、アカウント名は決まりの形のときだけ残す', () => {
    const rows = rowsToInvites([
      { id: 'i1', note: '山田さん', created_at: '2026-12-13T00:00:00Z', expires_at: '2026-12-16T00:00:00Z', status: 'used', account: 'taro' },
      { id: 'i2', note: 1, created_at: '2026-12-13T00:00:00Z', expires_at: '2026-12-16T00:00:00Z', status: 'unused', account: '<b>x</b>' },
      { id: 'i3', created_at: '2026-12-13T00:00:00Z', expires_at: '2026-12-16T00:00:00Z', status: 'deleted' },
      null,
    ])
    expect(rows).toEqual([
      { id: 'i1', note: '山田さん', createdAt: '2026-12-13T00:00:00Z', expiresAt: '2026-12-16T00:00:00Z', status: 'used', account: 'taro' },
      { id: 'i2', note: '', createdAt: '2026-12-13T00:00:00Z', expiresAt: '2026-12-16T00:00:00Z', status: 'unused', account: null },
    ])
    expect(rowsToInvites('x')).toEqual([])
  })
  it('利用者の行も同じ', () => {
    expect(rowsToMembers([
      { user_id: 'u1', account: null, is_owner: true, joined_at: '2026-11-19T00:00:00Z' },
      { user_id: 'u2', account: 'taro', is_owner: 'no', joined_at: '2026-12-13T00:00:00Z' },
    ])).toEqual([{ userId: 'u1', account: null, isOwner: true, joinedAt: '2026-11-19T00:00:00Z' }])
  })
})
