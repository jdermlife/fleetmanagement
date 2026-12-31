// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  platform: 'android',
  initialize: vi.fn(),
  requestConsentInfo: vi.fn(),
  showConsentForm: vi.fn(),
  showBanner: vi.fn(),
  removeBanner: vi.fn(),
  addListener: vi.fn(),
  listeners: new Map<string, (event: { height: number }) => void>(),
  removeListener: vi.fn(),
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => mocks.platform,
    isNativePlatform: () => mocks.platform !== 'web',
  },
}))

vi.mock('@capacitor-community/admob', () => ({
  AdMob: mocks,
  AdmobConsentStatus: { REQUIRED: 'REQUIRED' },
  BannerAdPosition: { TOP_CENTER: 'TOP_CENTER' },
  BannerAdSize: { ADAPTIVE_BANNER: 'ADAPTIVE_BANNER' },
  BannerAdPluginEvents: { SizeChanged: 'size', FailedToLoad: 'failed' },
}))

describe('Android navigation banner', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.listeners.clear()
    mocks.platform = 'android'
    mocks.initialize.mockResolvedValue(undefined)
    mocks.requestConsentInfo.mockResolvedValue({ canRequestAds: true })
    mocks.showBanner.mockResolvedValue(undefined)
    mocks.removeBanner.mockResolvedValue(undefined)
    mocks.removeListener.mockResolvedValue(undefined)
    mocks.addListener.mockImplementation(async (name, callback) => {
      mocks.listeners.set(name, callback)
      return { remove: mocks.removeListener }
    })
  })

  it('uses the top offset and releases the banner and listeners when hidden', async () => {
    const { mountAndroidNavigationBanner } = await import('../src/nativeAds')
    const onHeight = vi.fn()
    const remove = mountAndroidNavigationBanner(148, onHeight)

    await vi.waitFor(() => expect(mocks.showBanner).toHaveBeenCalledWith(expect.objectContaining({
      position: 'TOP_CENTER',
      margin: 148,
      adSize: 'ADAPTIVE_BANNER',
    })))
    mocks.listeners.get('size')!({ height: 60 })
    expect(onHeight).toHaveBeenLastCalledWith(60)

    remove()
    mocks.listeners.get('size')!({ height: 90 })
    await vi.waitFor(() => expect(mocks.removeListener).toHaveBeenCalledTimes(2))
    expect(mocks.removeBanner).toHaveBeenCalledOnce()
    expect(onHeight).toHaveBeenCalledTimes(1)
  })

  it('does not display an ad after navigating away during consent', async () => {
    let finishConsent!: (result: { canRequestAds: boolean }) => void
    mocks.requestConsentInfo.mockImplementationOnce(() => new Promise((resolve) => {
      finishConsent = resolve
    }))
    const { mountAndroidNavigationBanner } = await import('../src/nativeAds')
    const remove = mountAndroidNavigationBanner(148, vi.fn())
    await vi.waitFor(() => expect(mocks.requestConsentInfo).toHaveBeenCalledOnce())
    remove()
    finishConsent({ canRequestAds: true })

    // The next mount must wait for the cancelled one to finish.
    const removeNext = mountAndroidNavigationBanner(160, vi.fn())
    await vi.waitFor(() => expect(mocks.showBanner).toHaveBeenCalledOnce())
    expect(mocks.showBanner).toHaveBeenCalledWith(expect.objectContaining({ margin: 160 }))
    removeNext()
    await vi.waitFor(() => expect(mocks.removeBanner).toHaveBeenCalledOnce())
  })

  it('removes the old overlay before repositioning after a resize', async () => {
    const { mountAndroidNavigationBanner } = await import('../src/nativeAds')
    const first = mountAndroidNavigationBanner(148, vi.fn())
    await vi.waitFor(() => expect(mocks.showBanner).toHaveBeenCalledOnce())
    first()
    const second = mountAndroidNavigationBanner(96, vi.fn())
    await vi.waitFor(() => expect(mocks.showBanner).toHaveBeenCalledTimes(2))
    expect(mocks.removeBanner.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.showBanner.mock.invocationCallOrder[1])
    expect(mocks.initialize).toHaveBeenCalledOnce()
    second()
    await vi.waitFor(() => expect(mocks.removeBanner).toHaveBeenCalledTimes(2))
  })

  it('does not create a banner when consent disallows ads', async () => {
    mocks.requestConsentInfo.mockResolvedValue({ canRequestAds: false })
    const { initializeNativeAds, mountAndroidNavigationBanner } = await import('../src/nativeAds')
    const remove = mountAndroidNavigationBanner(148, vi.fn())
    await expect(initializeNativeAds()).resolves.toBe(false)
    remove()
    expect(mocks.showBanner).not.toHaveBeenCalled()
    expect(mocks.initialize).not.toHaveBeenCalled()
  })

  it('reports load failures and releases reserved space', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { mountAndroidNavigationBanner } = await import('../src/nativeAds')
    const onHeight = vi.fn()
    const remove = mountAndroidNavigationBanner(148, onHeight)
    await vi.waitFor(() => expect(mocks.showBanner).toHaveBeenCalledOnce())
    mocks.listeners.get('failed')!({ height: 0 })
    expect(onHeight).toHaveBeenLastCalledWith(0)
    expect(log).toHaveBeenCalledWith('[AdMob] Navigation banner could not load:', expect.any(Object))
    remove()
    await vi.waitFor(() => expect(mocks.removeBanner).toHaveBeenCalledOnce())
  })

  it.each(['ios', 'web'])('never touches native advertising on %s', async (platform) => {
    mocks.platform = platform
    const { mountAndroidNavigationBanner } = await import('../src/nativeAds')
    mountAndroidNavigationBanner(148, vi.fn())()
    expect(mocks.requestConsentInfo).not.toHaveBeenCalled()
    expect(mocks.addListener).not.toHaveBeenCalled()
    expect(mocks.showBanner).not.toHaveBeenCalled()
    expect(mocks.removeBanner).not.toHaveBeenCalled()
  })
})
