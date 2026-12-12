import { afterEach, describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { parseHash, hrefFor, isSettingsLike } from '../app/router.ts'
import { renderApp, waitForHeading } from '../test/renderApp.tsx'
import { fullSample as sample } from '../test/sampleData.ts'

afterEach(() => {
  window.location.hash = ''
})

describe('使い方', () => {
  it('#/help で使い方が出る。区分は6つ', async () => {
    renderApp('#/help', sample)
    expect(await waitForHeading('使い方')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'ホーム画面に追加',
      '画面の見方',
      '右上のアカウントのメニュー',
      'ログイン',
      'データについて',
      '困ったとき',
    ])
  })

  it('ホーム画面に追加は iPhone と Android の手順を3つずつ、順番に出す', async () => {
    renderApp('#/help', sample)
    await waitForHeading('使い方')
    const lists = screen.getAllByRole('list').filter((list) => list.tagName === 'OL')
    expect(lists).toHaveLength(2)
    for (const list of lists) expect(list.querySelectorAll('li')).toHaveLength(3)
    expect(lists[0]?.textContent).toContain('ホーム画面に追加')
  })

  it('画面の文言にかっこ書きの補足が無い', async () => {
    renderApp('#/help', sample)
    await waitForHeading('使い方')
    const main = screen.getByRole('heading', { level: 1, name: '使い方' }).closest('section')
    expect(main?.textContent).not.toMatch(/[((]/)
  })

  it('ルーター:#/help を読み書きでき、設定と同じく戻り先を覚える画面に入る', () => {
    expect(parseHash('#/help')).toEqual({ name: 'help' })
    expect(hrefFor({ name: 'help' })).toBe('#/help')
    expect(isSettingsLike({ name: 'help' })).toBe(true)
  })
})
