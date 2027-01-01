import { act, cleanup, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  platform: 'android',
  mount: vi.fn(),
  remove: vi.fn(),
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => mocks.platform,
    isNativePlatform: () => mocks.platform !== 'web',
  },
}))
vi.mock('../src/nativeAds', () => ({ mountAndroidNavigationBanner: mocks.mount }))

import AndroidNavigationAd, { BANNER_GAP } from '../src/components/AndroidNavigationAd'

describe('navigation banner layout', () => {
  function Layout({ enabled = true }: { enabled?: boolean }) {
    const [height, setHeight] = useState(0)
    return (
      <>
        <AndroidNavigationAd enabled={enabled} height={height} onHeightChange={setHeight} />
        <header style={height > 0 ? { top: `calc(${height + BANNER_GAP * 2}px + env(safe-area-inset-top))` } : undefined}>Navigation</header>
        <main>Financial data</main>
      </>
    )
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.platform = 'android'
    mocks.mount.mockReturnValue(mocks.remove)
    vi.stubGlobal('innerWidth', 390)
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('reserves space above navigation and repositions on width changes', () => {
    render(<Layout />)
    expect(mocks.mount).toHaveBeenLastCalledWith(8, expect.any(Function))
    expect(screen.queryByRole('complementary', { name: 'Advertisement' })).toBeNull()
    act(() => mocks.mount.mock.calls.at(-1)![1](60))
    const slot = screen.getByRole('complementary', { name: 'Advertisement' })
    expect(slot.style.height).toBe('76px')
    const navigation = screen.getByRole('banner')
    expect(slot.nextElementSibling).toBe(navigation)
    expect(navigation.style.top).toBe('calc(76px + env(safe-area-inset-top))')

    vi.stubGlobal('innerWidth', 800)
    act(() => window.dispatchEvent(new Event('resize')))
    expect(mocks.remove).toHaveBeenCalled()
    expect(mocks.mount).toHaveBeenLastCalledWith(8, expect.any(Function))
    expect(screen.queryByRole('complementary', { name: 'Advertisement' })).toBeNull()
    expect(navigation.style.top).toBe('')
  })

  it('removes the banner and reserved space when the placement is disabled', () => {
    const view = render(<Layout />)
    act(() => mocks.mount.mock.calls.at(-1)![1](60))
    view.rerender(<Layout enabled={false} />)
    expect(mocks.remove).toHaveBeenCalled()
    expect(screen.queryByRole('complementary', { name: 'Advertisement' })).toBeNull()
    expect(screen.getByRole('banner').style.top).toBe('')
  })

  it.each(['ios', 'web'])('does not mount an ad or reserve space on %s', (platform) => {
    mocks.platform = platform
    render(<Layout />)
    expect(mocks.mount).not.toHaveBeenCalled()
    expect(screen.queryByRole('complementary', { name: 'Advertisement' })).toBeNull()
  })
})
