import { act, cleanup, render, screen } from '@testing-library/react'
import { createRef } from 'react'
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

import AndroidNavigationAd from '../src/components/AndroidNavigationAd'

describe('navigation banner layout', () => {
  let resize: () => void
  let navigationHeight: number
  let navigationWidth: number

  function Layout({ enabled = true }: { enabled?: boolean }) {
    const ref = createRef<HTMLElement>()
    return (
      <>
        <header ref={ref}>Navigation</header>
        <AndroidNavigationAd navigationRef={ref} enabled={enabled} />
        <main>Financial data</main>
      </>
    )
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.platform = 'android'
    mocks.mount.mockReturnValue(mocks.remove)
    navigationHeight = 140
    navigationWidth = 390
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      top: 0, bottom: navigationHeight, left: 0, right: navigationWidth,
      height: navigationHeight, width: navigationWidth, x: 0, y: 0, toJSON: () => ({}),
    }))
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback }
      observe() {}
      disconnect() {}
    })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('reserves the reported native ad height below navigation and repositions on resize', () => {
    render(<Layout />)
    expect(mocks.mount).toHaveBeenLastCalledWith(148, expect.any(Function))
    expect(screen.queryByRole('complementary', { name: 'Advertisement' })).toBeNull()
    act(() => mocks.mount.mock.calls.at(-1)![1](60))
    const slot = screen.getByRole('complementary', { name: 'Advertisement' })
    expect(slot.style.height).toBe('76px')
    expect(slot.style.top).toBe('calc(140px + env(safe-area-inset-top))')
    expect(slot.nextElementSibling?.textContent).toBe('Financial data')

    navigationHeight = 96
    navigationWidth = 800
    act(() => resize())
    expect(mocks.remove).toHaveBeenCalled()
    expect(mocks.mount).toHaveBeenLastCalledWith(104, expect.any(Function))
    expect(screen.queryByRole('complementary', { name: 'Advertisement' })).toBeNull()
  })

  it('removes the banner and reserved space when the placement is disabled', () => {
    const view = render(<Layout />)
    act(() => mocks.mount.mock.calls.at(-1)![1](60))
    view.rerender(<Layout enabled={false} />)
    expect(mocks.remove).toHaveBeenCalled()
    expect(screen.queryByRole('complementary', { name: 'Advertisement' })).toBeNull()
  })

  it.each(['ios', 'web'])('does not mount an ad or reserve space on %s', (platform) => {
    mocks.platform = platform
    render(<Layout />)
    expect(mocks.mount).not.toHaveBeenCalled()
    expect(screen.queryByRole('complementary', { name: 'Advertisement' })).toBeNull()
  })
})
