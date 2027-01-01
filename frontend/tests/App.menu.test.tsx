import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockFetchCurrentUser, mockGetAuthToken, mockGetMyStoreEntitlements, mockGetMySubscription, mockLogout, mockPrepareAutosavesForFastLogout, mockSynchronizeBuildProfileDraft, mockMountNavigationBanner, platform } = vi.hoisted(() => ({
  mockFetchCurrentUser: vi.fn(),
  mockGetAuthToken: vi.fn(),
  mockGetMyStoreEntitlements: vi.fn(),
  mockGetMySubscription: vi.fn(),
  mockLogout: vi.fn(),
  mockPrepareAutosavesForFastLogout: vi.fn(),
  mockSynchronizeBuildProfileDraft: vi.fn(),
  mockMountNavigationBanner: vi.fn(),
  platform: { value: 'web' },
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => platform.value,
    isNativePlatform: () => platform.value !== 'web',
  },
}))

vi.mock('../src/nativeAds', () => ({
  mountAndroidNavigationBanner: mockMountNavigationBanner,
  isPrivacyOptionsFormRequired: vi.fn().mockResolvedValue(false),
  showPrivacyOptionsForm: vi.fn(),
}))

vi.mock('../src/api', () => ({
  fetchCurrentUser: mockFetchCurrentUser,
  getErrorMessage: (_error: unknown, fallback: string) => fallback,
  getAuthToken: mockGetAuthToken,
  getMyStoreEntitlements: mockGetMyStoreEntitlements,
  getMySubscription: mockGetMySubscription,
  listPublicSubscriptionPlans: vi.fn().mockResolvedValue([]),
  logout: mockLogout,
}))

vi.mock('../src/autosave/useAutosaveDraft', () => ({
  prepareAutosavesForFastLogout: mockPrepareAutosavesForFastLogout,
}))
vi.mock('../src/autosave/buildProfileSync', () => ({
  synchronizeBuildProfileDraft: mockSynchronizeBuildProfileDraft,
}))

vi.mock('../src/components/AutosaveStatus', () => ({ default: () => null }))
vi.mock('../src/components/ai/FloatingChatbot', () => ({ default: () => null }))
vi.mock('../src/pages/auth/LoginPage', () => ({
  default: () => <h1>Login Page</h1>,
}))
vi.mock('../src/pages/auth/RegisterPage', () => ({
  default: () => <h1>Register Page</h1>,
}))
vi.mock('../src/pages/scoring/LendingScorecard', () => ({
  default: () => <h1>Authenticated Lending Scorecard</h1>,
}))

import App from '../src/App'

function createStorageMock(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => data.delete(key),
    setItem: (key, value) => data.set(key, String(value)),
  }
}

describe('App account menu accordions', () => {
  beforeEach(() => {
    platform.value = 'web'
    mockGetAuthToken.mockReturnValue('access-token')
    mockFetchCurrentUser.mockResolvedValue({
      id: 1,
      username: 'admin-user',
      email: 'admin@example.com',
      role: 'admin',
      roles: ['admin'],
      permissions: ['manage:system'],
      isActive: true,
      subscriptionId: null,
      createdAt: '2026-08-09T00:00:00Z',
      updatedAt: '2026-08-09T00:00:00Z',
      lastLoginAt: null,
    })
    mockLogout.mockResolvedValue(undefined)
    mockGetMySubscription.mockResolvedValue({
      status: 'ACTIVE',
      subscription_type: 'PAID',
    })
    mockPrepareAutosavesForFastLogout.mockResolvedValue(undefined)
    mockSynchronizeBuildProfileDraft.mockResolvedValue(undefined)
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    })
    Object.defineProperty(window, 'localStorage', {
      value: createStorageMock(),
      configurable: true,
    })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it.each([
    ['/login', 'Login Page'],
    ['/register', 'Register Page'],
  ])('does not request Android navigation ads on %s', async (path, heading) => {
    platform.value = 'android'
    render(
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>,
    )

    await screen.findByRole('heading', { name: heading })
    expect(mockMountNavigationBanner).not.toHaveBeenCalled()
    expect(screen.queryByRole('complementary', { name: 'Advertisement' })).toBeNull()
  })

  it('places the Android banner above the app title and hides it when the menu opens', async () => {
    platform.value = 'android'
    const removeBanner = vi.fn()
    mockMountNavigationBanner.mockReturnValue(removeBanner)
    render(
      <MemoryRouter initialEntries={['/menu-test']}>
        <App />
      </MemoryRouter>,
    )

    expect(mockMountNavigationBanner).toHaveBeenCalledWith(8, expect.any(Function))
    act(() => mockMountNavigationBanner.mock.calls.at(-1)![1](60))
    const ad = screen.getByRole('complementary', { name: 'Advertisement' })
    const header = screen.getByRole('banner')
    expect(ad.nextElementSibling).toBe(header)
    expect(header.style.top).toBe('calc(76px + env(safe-area-inset-top))')
    expect(screen.getByRole('heading', { name: 'FINANCIAL HEALTH' })).toBeTruthy()

    fireEvent.click(await screen.findByRole('button', { name: 'Toggle account and application menu' }))
    expect(removeBanner).toHaveBeenCalled()
    expect(screen.queryByRole('complementary', { name: 'Advertisement' })).toBeNull()
    expect(header.style.top).toBe('')
  })

  it('collapses Administration and Profile while keeping Sign Out visible', async () => {
    render(
      <MemoryRouter initialEntries={['/menu-test']}>
        <App />
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Toggle account and application menu' }))

    const billManagerLink = screen.getByRole('link', { name: 'Bill Manager' })
    const reportsLink = screen.getByRole('link', { name: 'Reports & Statements' })
    const financialDecisionsLink = screen.getByRole('link', { name: 'Financial Decisions' })
    expect(reportsLink.getAttribute('href')).toBe('/reports-statements')
    expect(billManagerLink.nextElementSibling).toBe(reportsLink)
    expect(reportsLink.nextElementSibling).toBe(financialDecisionsLink)

    const administrationToggle = screen.getByRole('button', { name: 'ADMINISTRATION' })
    expect(administrationToggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('link', { name: 'Calculation Models' })).toBeTruthy()

    fireEvent.click(administrationToggle)
    expect(administrationToggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'Calculation Models' })).toBeNull()

    const profileToggle = screen.getByRole('button', { name: 'PROFILE' })
    expect(screen.getByRole('link', { name: 'Account Settings' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign Out' })).toBeTruthy()

    fireEvent.click(profileToggle)
    expect(profileToggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'Account Settings' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Billing' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Support' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign Out' })).toBeTruthy()
  })

  it('keeps normal pages available during trial grace', async () => {
    mockFetchCurrentUser.mockResolvedValue({
      id: 2,
      username: 'grace-user',
      email: 'grace@example.com',
      role: 'admin',
      roles: ['admin'],
      permissions: ['manage:system'],
      isActive: true,
      subscriptionId: null,
      createdAt: '2026-09-28T00:00:00Z',
      updatedAt: '2026-09-28T00:00:00Z',
      lastLoginAt: null,
      accessState: 'GRACE',
      trialExpiresAt: '2026-09-30T00:00:00Z',
      graceExpiresAt: '2026-10-02T00:00:00Z',
      paymentRequired: true,
    })

    render(
      <MemoryRouter initialEntries={['/financial-decisions']}>
        <App />
      </MemoryRouter>,
    )
    await waitFor(() => expect(mockFetchCurrentUser).toHaveBeenCalled())
    expect(document.querySelector('.content-grace-period')).toBeNull()
    expect(screen.queryByText(/Trial grace period active/)).toBeNull()
  })

  it('navigates to login while logout work remains pending', async () => {
    mockPrepareAutosavesForFastLogout.mockReturnValue(new Promise<void>(() => undefined))
    mockLogout.mockReturnValue(new Promise<void>(() => undefined))

    render(
      <MemoryRouter initialEntries={['/menu-test']}>
        <App />
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Toggle account and application menu' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }))

    expect(mockPrepareAutosavesForFastLogout).toHaveBeenCalledTimes(1)
    expect(mockLogout).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('heading', { name: 'Login Page' })).toBeTruthy()
  })

  it('renders the fees disclosure without authentication', async () => {
    mockGetAuthToken.mockReturnValue(null)

    render(
      <MemoryRouter initialEntries={['/fees']}>
        <App />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Subscription Fees Disclosure' })).toBeTruthy()
  })

  it('mounts authenticated content while profile synchronization runs in the background', async () => {
    mockSynchronizeBuildProfileDraft.mockReturnValue(new Promise<void>(() => undefined))

    render(
      <MemoryRouter initialEntries={['/menu-test']}>
        <App />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('button', { name: 'Toggle account and application menu' })).toBeTruthy()
    expect(mockSynchronizeBuildProfileDraft).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Synchronizing profile...')).toBeNull()
  })

  it('shows registration actions for unauthenticated Lending Scorecard access', async () => {
    mockGetAuthToken.mockReturnValue(null)

    render(
      <MemoryRouter initialEntries={['/lending-scorecard']}>
        <App />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Register to access Credit Health Scorecard' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Register Now' }).getAttribute('href')).toBe('/register')
    expect(mockGetMySubscription).not.toHaveBeenCalled()
  })

  it.each([
    {
      username: 'multi-role-admin',
      role: 'subscriber_borrower',
      roles: ['subscriber_borrower', 'admin'],
    },
  ])('opens Lending Scorecard for effective Admin $username', async ({ username, role, roles }) => {
    mockFetchCurrentUser.mockResolvedValue({
      id: 4,
      username,
      email: `${username}@example.com`,
      role,
      roles,
      permissions: [],
      isActive: true,
      subscriptionId: null,
      createdAt: '2026-09-17T00:00:00Z',
      updatedAt: '2026-09-17T00:00:00Z',
      lastLoginAt: null,
    })

    render(
      <MemoryRouter initialEntries={['/lending-scorecard']}>
        <App />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Authenticated Lending Scorecard' })).toBeTruthy()
    expect(mockGetMySubscription).not.toHaveBeenCalled()
  })

  it('shows monthly subscription action for a trial subscriber', async () => {
    mockFetchCurrentUser.mockResolvedValue({
      id: 2,
      username: 'trial-user',
      email: 'trial@example.com',
      role: 'subscriber_borrower',
      roles: ['subscriber_borrower'],
      permissions: [],
      isActive: true,
      subscriptionId: 2,
      createdAt: '2026-09-17T00:00:00Z',
      updatedAt: '2026-09-17T00:00:00Z',
      lastLoginAt: null,
    })
    mockGetMySubscription.mockResolvedValue({
      status: 'TRIAL',
      subscription_type: 'TRIAL',
    })

    render(
      <MemoryRouter initialEntries={['/lending-scorecard']}>
        <App />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Subscribe to access Lending Scorecard' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'View Monthly Plans' }).getAttribute('href')).toBe('/subscription-payment')
    expect(screen.queryByRole('heading', { name: 'Authenticated Lending Scorecard' })).toBeNull()
  })

  it('opens Lending Scorecard for an active paid subscriber', async () => {
    mockFetchCurrentUser.mockResolvedValue({
      id: 3,
      username: 'paid-user',
      email: 'paid@example.com',
      role: 'subscriber_borrower',
      roles: ['subscriber_borrower'],
      permissions: [],
      isActive: true,
      subscriptionId: 3,
      createdAt: '2026-09-17T00:00:00Z',
      updatedAt: '2026-09-17T00:00:00Z',
      lastLoginAt: null,
    })

    render(
      <MemoryRouter initialEntries={['/lending-scorecard']}>
        <App />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Authenticated Lending Scorecard' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Subscribe to access Lending Scorecard' })).toBeNull()
  })

  it.each(['android', 'ios'])('opens Lending Scorecard for a %s reports-only purchase', async (nativePlatform) => {
    platform.value = nativePlatform
    mockFetchCurrentUser.mockResolvedValue({
      id: 5,
      username: 'reports-user',
      email: 'reports@example.com',
      role: 'subscriber_borrower',
      roles: ['subscriber_borrower'],
      permissions: [],
      isActive: true,
      subscriptionId: null,
      createdAt: '2026-09-17T00:00:00Z',
      updatedAt: '2026-09-17T00:00:00Z',
      lastLoginAt: null,
    })
    mockGetMyStoreEntitlements.mockResolvedValue({
      subscription_grants_all: false,
      reports: true,
      statements: false,
      certifications: false,
      scores: false,
    })

    render(
      <MemoryRouter initialEntries={['/lending-scorecard']}>
        <App />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Authenticated Lending Scorecard' })).toBeTruthy()
    expect(mockGetMySubscription).not.toHaveBeenCalled()
  })
})
