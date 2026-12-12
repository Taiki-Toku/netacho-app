// 更新の案内(FUT-05、詳細設計 10章、TST-UPD-01〜03)
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CHECK_INTERVAL_MS, commitOf, isUpdateAvailable, useAppUpdate } from './appUpdate.ts'

describe('isUpdateAvailable', () => {
  it('TST-UPD-01 配信中の版が違えば true、同じなら false', async () => {
    expect(await isUpdateAvailable('abc1234', () => Promise.resolve({ commit: 'def5678' }))).toBe(true)
    expect(await isUpdateAvailable('abc1234', () => Promise.resolve({ commit: 'abc1234' }))).toBe(false)
  })

  it('TST-UPD-02 手元のビルド・通信の失敗・形の違いでは案内しない', async () => {
    expect(await isUpdateAvailable('local', () => Promise.resolve({ commit: 'def5678' }))).toBe(false)
    expect(await isUpdateAvailable('abc1234', () => Promise.reject(new Error('offline')))).toBe(false)
    expect(await isUpdateAvailable('abc1234', () => Promise.resolve(null))).toBe(false)
    expect(await isUpdateAvailable('abc1234', () => Promise.resolve({ commit: '<b>x</b>' }))).toBe(false)
    expect(commitOf({ commit: 'ABC1234' })).toBeNull()
    expect(commitOf('abc1234')).toBeNull()
  })
})

describe('useAppUpdate', () => {
  it('TST-UPD-03 表示に戻ったときだけ、10 分に1回まで確かめる', async () => {
    let time = 0
    const fetchJson = vi.fn(() => Promise.resolve({ commit: 'def5678' }))
    const { result } = renderHook(() => useAppUpdate('abc1234', fetchJson, () => time))
    // 開いた直後は確かめない
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(fetchJson).not.toHaveBeenCalled()
    time = CHECK_INTERVAL_MS
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
    })
    expect(fetchJson).toHaveBeenCalledTimes(1)
    expect(result.current).toBe(true)
  })
})
