import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SCROLL_MEMORY_LIMIT, ScrollMemory, useScrollMemory } from './useScrollMemory.ts'

describe('ScrollMemory(戻ったら元の位置へ。詳細設計 5.7.3)', () => {
  it('TST-BACK-01 ハッシュ全体ごとに覚え、上限 50 件を越えたら古いものから捨てる。覚え直したものは新しい側へ', () => {
    expect(SCROLL_MEMORY_LIMIT).toBe(50)
    const memory = new ScrollMemory()
    for (let index = 0; index < SCROLL_MEMORY_LIMIT; index += 1) memory.remember(`#/search?q=${index}`, index)
    expect(memory.size).toBe(50)
    // 0 番を覚え直すと新しい側へ移り、次に捨てられるのは 1 番
    memory.remember('#/search?q=0', 999)
    memory.remember('#/home', 10)
    expect(memory.size).toBe(50)
    expect(memory.recall('#/search?q=0')).toBe(999)
    expect(memory.recall('#/search?q=1')).toBeUndefined()
    expect(memory.recall('#/search?q=2')).toBe(2)
    expect(memory.recall('#/home')).toBe(10)
    // 絞り込みが違えば別のもの
    memory.remember('#/genre/product', 100)
    memory.remember('#/genre/product?kind=release', 200)
    expect(memory.recall('#/genre/product')).toBe(100)
    expect(memory.recall('#/genre/product?kind=release')).toBe(200)
  })
})

describe('戻った一覧の行の位置', () => {
  const originalURL = window.location.href
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    history.replaceState(null, '', originalURL)
    document.body.replaceChildren()
  })

  function goBack(withRow = true, y = 900) {
    vi.useFakeTimers()
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined)
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    history.replaceState(null, '', '#/list')
    const { rerender, unmount } = renderHook(
      (screenKey: string) => useScrollMemory({ screenKey, ready: true, keepsPosition: () => true }),
      { initialProps: 'list' },
    )
    const header = document.createElement('header')
    const main = document.createElement('main')
    document.body.append(header, main)
    header.getBoundingClientRect = () => new DOMRect(0, 0, 320, 60)
    function addRow(href: string, top: number) {
      const row = document.createElement('li')
      const link = document.createElement('a')
      link.href = href
      row.append(link)
      main.append(row)
      row.getBoundingClientRect = () => new DOMRect(0, top, 320, 80)
      return row
    }
    addRow('#/hidden', 20)
    addRow('#/item', 100)
    vi.stubGlobal('scrollY', y)
    window.dispatchEvent(new Event('scroll'))
    function navigate(key: string) {
      const oldURL = location.href
      history.replaceState(null, '', '#/' + key)
      window.dispatchEvent(new PopStateEvent('popstate'))
      main.replaceChildren()
      window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: location.href }))
    }
    navigate('detail')
    rerender('detail')
    navigate('list')
    addRow('#/hidden', 200)
    const row = addRow(withRow ? '#/item' : '#/other', 1200)
    rerender('list')
    expect(scrollTo).toHaveBeenLastCalledWith(0, y)
    return { scrollBy, row, unmount }
  }

  it('バーに隠れた行を飛ばし、6フレームだけ1pxを超えるずれを直す', () => {
    const { scrollBy, row } = goBack()
    vi.advanceTimersToNextFrame()
    expect(scrollBy).toHaveBeenCalledWith(0, 1100)
    row.getBoundingClientRect = () => new DOMRect(0, 101, 320, 80)
    vi.advanceTimersToNextFrame()
    expect(scrollBy).toHaveBeenCalledTimes(1)
    row.getBoundingClientRect = () => new DOMRect(0, 80, 320, 80)
    vi.advanceTimersByTime(200)
    expect(scrollBy).toHaveBeenCalledTimes(5)
    expect(scrollBy).toHaveBeenLastCalledWith(0, -20)
  })

  it('同じリンクの行がなければ補正しない', () => {
    const { scrollBy } = goBack(false)
    vi.advanceTimersByTime(200)
    expect(scrollBy).not.toHaveBeenCalled()
  })

  it('先頭では補正しない', () => {
    const { scrollBy } = goBack(true, 0)
    vi.advanceTimersByTime(200)
    expect(scrollBy).not.toHaveBeenCalled()
  })

  it.each(['touchstart', 'pointerdown', 'wheel', 'keydown', 'popstate', 'hashchange', 'unmount'])(
    '%s で補正を止める',
    (event) => {
      const { scrollBy, unmount } = goBack()
      vi.advanceTimersToNextFrame()
      if (event === 'unmount') unmount()
      else window.dispatchEvent(new Event(event))
      vi.advanceTimersByTime(200)
      expect(scrollBy).toHaveBeenCalledTimes(1)
    },
  )

  it('上限を越えると古い行の控えも捨てる', () => {
    const memory = new ScrollMemory()
    const anchor = { index: 2, href: '#/item', top: 80 }
    for (let i = 0; i <= SCROLL_MEMORY_LIMIT; i += 1) memory.remember('#/' + i, 100, anchor)
    expect(memory.recallAnchor('#/0')).toBeUndefined()
    expect(memory.recallAnchor('#/1')).toEqual(anchor)
  })
})
