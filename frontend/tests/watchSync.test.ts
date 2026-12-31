// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  platform: 'android',
  setAccount: vi.fn(),
  updateSnapshot: vi.fn(),
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => mocks.platform,
    isNativePlatform: () => mocks.platform !== 'web',
  },
  registerPlugin: () => mocks,
}))

describe('account-scoped Android watch synchronization', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.platform = 'android'
    mocks.setAccount.mockResolvedValue(undefined)
    mocks.updateSnapshot.mockResolvedValue({ saved: true, sent: true })
  })

  it('binds the signed-in account before sending automatic updates', async () => {
    const { setAndroidWatchAccount, WatchSync } = await import('../src/native/watchSync')
    let finishAccountSync!: () => void
    mocks.setAccount.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishAccountSync = resolve
    }))
    setAndroidWatchAccount(7)
    const snapshot = { updatedAt: '2026-12-31T00:00:00Z', budget: { score: 80 } }
    const result = WatchSync.updateSnapshot({ snapshot })
    await vi.waitFor(() => expect(mocks.setAccount).toHaveBeenCalledWith({ userId: '7' }))
    expect(mocks.updateSnapshot).not.toHaveBeenCalled()
    finishAccountSync()
    await expect(result).resolves.toEqual({ saved: true, sent: true })
    expect(mocks.updateSnapshot).toHaveBeenCalledWith({ userId: '7', snapshot })
  })

  it('orders account switches and clears the watch on logout', async () => {
    const { setAndroidWatchAccount, WatchSync } = await import('../src/native/watchSync')
    const snapshot = { updatedAt: '2026-12-31T00:00:00Z' }
    setAndroidWatchAccount(7)
    const first = WatchSync.updateSnapshot({ snapshot })
    setAndroidWatchAccount(8)
    const second = WatchSync.updateSnapshot({ snapshot })
    setAndroidWatchAccount(null)
    await Promise.all([first, second])
    await vi.waitFor(() => expect(mocks.setAccount).toHaveBeenLastCalledWith({ userId: null }))
    expect(mocks.updateSnapshot.mock.calls.map(([options]) => options.userId)).toEqual(['7', '8'])
    expect(mocks.updateSnapshot.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.setAccount.mock.invocationCallOrder[1])
    expect(mocks.updateSnapshot.mock.invocationCallOrder[1])
      .toBeLessThan(mocks.setAccount.mock.invocationCallOrder[2])
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(WatchSync.updateSnapshot({ snapshot })).rejects.toThrow('Sign in')
    log.mockRestore()
    expect(mocks.updateSnapshot).toHaveBeenCalledTimes(2)
  })

  it('reports publish failures and allows subsequent retries', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { setAndroidWatchAccount, WatchSync } = await import('../src/native/watchSync')
    setAndroidWatchAccount(7)
    mocks.updateSnapshot.mockRejectedValueOnce(new Error('Data Layer unavailable'))
    const options = { snapshot: { updatedAt: '2026-12-31T00:00:00Z' } }
    await expect(WatchSync.updateSnapshot(options)).rejects.toThrow('Data Layer unavailable')
    await expect(WatchSync.updateSnapshot(options)).resolves.toEqual({ saved: true, sent: true })
    expect(log).toHaveBeenCalledWith('[WatchSync] Android synchronization failed', expect.any(Error))
    log.mockRestore()
  })

  it('does not call Android account methods on web or iOS', async () => {
    const { setAndroidWatchAccount, WatchSync } = await import('../src/native/watchSync')
    mocks.platform = 'ios'
    setAndroidWatchAccount(7)
    mocks.platform = 'web'
    setAndroidWatchAccount(null)
    await expect(WatchSync.updateSnapshot({ snapshot: { updatedAt: '' } }))
      .resolves.toEqual({ saved: false, sent: false })
    expect(mocks.setAccount).not.toHaveBeenCalled()
    expect(mocks.updateSnapshot).not.toHaveBeenCalled()
  })
})
