// 更新の案内(FUT-05、詳細設計 10章、TST-UPD-01〜03)
import { act, renderHook, waitFor } from '@testing-library/react'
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
  function setVisibility(value: DocumentVisibilityState) {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value })
  }

  it('TST-UPD-03 表示に戻ったときだけ、10 分に1回まで確かめ、案内の後はもう通信しない', async () => {
    let time = 0
    const fetchJson = vi.fn(() => Promise.resolve({ commit: 'def5678' }))
    const { result } = renderHook(() => useAppUpdate('abc1234', fetchJson, () => time))
    setVisibility('visible')
    // 開いた直後は確かめない
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(fetchJson).not.toHaveBeenCalled()
    // 裏に回ったときは確かめない
    time = CHECK_INTERVAL_MS
    setVisibility('hidden')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(fetchJson).not.toHaveBeenCalled()
    // 止めておいたページから戻ったとき(pageshow の persisted)は確かめる
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })
    await waitFor(() => {
      expect(result.current).toBe(true)
    })
    expect(fetchJson).toHaveBeenCalledTimes(1)
    time = CHECK_INTERVAL_MS * 3
    setVisibility('visible')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(fetchJson).toHaveBeenCalledTimes(1)
  })
})
