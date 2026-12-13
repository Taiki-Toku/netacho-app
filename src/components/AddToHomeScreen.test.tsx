import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AddToHomeScreen, detectHomeScreenPlatform } from './AddToHomeScreen.tsx'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
const never = () => false

describe('detectHomeScreenPlatform', () => {
  it('iPhone の Safari は ios、ホーム画面から開いていれば installed', () => {
    expect(detectHomeScreenPlatform({ userAgent: IPHONE }, never)).toBe('ios')
    expect(detectHomeScreenPlatform({ userAgent: IPHONE, standalone: true }, never)).toBe('installed')
  })
  it('指で触れる Mac の名乗りは iPad とみなして ios、ふつうの Mac は other', () => {
    expect(detectHomeScreenPlatform({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 5 }, never)).toBe('ios')
    expect(detectHomeScreenPlatform({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 0 }, never)).toBe('other')
  })
  it('Android は android、display-mode が standalone なら installed', () => {
    expect(detectHomeScreenPlatform({ userAgent: ANDROID }, never)).toBe('android')
    expect(detectHomeScreenPlatform({ userAgent: ANDROID }, () => true)).toBe('installed')
  })
})

describe('AddToHomeScreen', () => {
  it('installed では何も出さない', () => {
    const { container } = render(<AddToHomeScreen platform="installed" />)
    expect(container).toBeEmptyDOMElement()
  })
  it('ios では共有 → ホーム画面に追加 → 追加 の3つの手順を順に出す', () => {
    render(<AddToHomeScreen platform="ios" />)
    expect(screen.getByRole('heading', { name: 'ホーム画面に追加' })).toBeInTheDocument()
    const steps = screen.getAllByRole('listitem')
    expect(steps).toHaveLength(3)
    expect(steps[0]).toHaveTextContent('共有のボタン')
    expect(steps[1]).toHaveTextContent('「ホーム画面に追加」')
    expect(steps[2]).toHaveTextContent('「追加」')
  })
  it('android ではメニューからの手順を出す', () => {
    render(<AddToHomeScreen platform="android" />)
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('メニューのボタン')
  })
  it('other では手順を出さず、一文だけ', () => {
    render(<AddToHomeScreen platform="other" />)
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(screen.getByText(/スマートフォンで開くと/)).toBeInTheDocument()
  })
  it('文言にかっこ書きの補足を使わない', () => {
    for (const platform of ['ios', 'android', 'other'] as const) {
      const { container, unmount } = render(<AddToHomeScreen platform={platform} />)
      expect(container.textContent).not.toMatch(/[(（][^)）]*[)）]/)
      unmount()
    }
  })
})
