import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockNavigate, mockRequestAppleSignInToken, mockLogin, mockLoginWithApple, mockLoginWithGoogle } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockRequestAppleSignInToken: vi.fn(),
  mockLogin: vi.fn(),
  mockLoginWithApple: vi.fn(),
  mockLoginWithGoogle: vi.fn(),
}))
const nativePlatform = vi.hoisted(() => ({ value: 'web' }))

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => nativePlatform.value,
    isNativePlatform: () => nativePlatform.value !== 'web',
  },
}))

vi.mock('@react-oauth/google', () => ({
  GoogleLogin: ({ onSuccess }: { onSuccess: (response: { credential?: string }) => void }) => (
    <button type="button" onClick={() => onSuccess({ credential: 'google-identity-token-123' })}>
      Continue with Google
    </button>
  ),
}))

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

vi.mock('../src/appleAuth', () => ({
  requestAppleSignInToken: mockRequestAppleSignInToken,
}))

vi.mock('axios', () => ({
  default: {
    isAxiosError: (error: unknown) => {
      return Boolean(error && typeof error === 'object' && 'isAxiosError' in error)
    },
  },
}))

vi.mock('../src/api', () => ({
  getErrorMessage: (_error: unknown, fallback: string) => fallback,
  getMySubscription: vi.fn().mockResolvedValue({ status: 'ACTIVE' }),
  login: mockLogin,
  loginWithGoogle: mockLoginWithGoogle,
  loginWithApple: mockLoginWithApple,
}))

import LoginPage from '../src/pages/auth/LoginPage'

function createStorageMock(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear() {
      data.clear()
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null
    },
    key(index: number) {
      const keys = Array.from(data.keys())
      return keys[index] ?? null
    },
    removeItem(key: string) {
      data.delete(key)
    },
    setItem(key: string, value: string) {
      data.set(key, String(value))
    },
  }
}

describe('LoginPage Apple sign-in', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
  })

  beforeEach(() => {
    nativePlatform.value = 'web'
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'google-client-id')
    vi.stubEnv('VITE_APPLE_CLIENT_ID', 'com.quantech.filscore.web')
    const storageMock = createStorageMock()
    Object.defineProperty(window, 'localStorage', {
      value: storageMock,
      configurable: true,
      writable: true,
    })
    Object.defineProperty(globalThis, 'localStorage', {
      value: storageMock,
      configurable: true,
      writable: true,
    })
    mockNavigate.mockReset()
    mockRequestAppleSignInToken.mockReset()
    mockLogin.mockReset()
    mockLoginWithApple.mockReset()
    mockLoginWithGoogle.mockReset()
  })

  it('reveals email and password login only after Other Email is selected', async () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    expect(screen.queryByPlaceholderText('Email or username')).toBeNull()
    expect(screen.queryByPlaceholderText('Password')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Log In' })).toBeNull()

    const otherEmailButton = screen.getByRole('button', { name: 'Other Email' })
    const rememberMeCheckbox = screen.getByRole('checkbox', { name: /remember me/i })
    expect(otherEmailButton.classList.contains('login-art-provider-button')).toBe(true)
    expect(otherEmailButton.nextElementSibling).toBe(rememberMeCheckbox.closest('label'))
    await userEvent.click(otherEmailButton)

    expect(screen.getByPlaceholderText('Email or username')).toBeTruthy()
    expect(screen.getByPlaceholderText('Password')).toBeTruthy()
    expect(rememberMeCheckbox).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Log In' })).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Log In' }) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.queryByRole('button', { name: 'Other Email' })).toBeNull()
  })

  it('hides Google and other email sign-in on iOS', () => {
    nativePlatform.value = 'ios'

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    expect(screen.queryByRole('button', { name: /continue with google/i })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Other Email' })).toBeNull()
    expect(screen.queryByPlaceholderText('Email or username')).toBeNull()
    expect(screen.getByText('Use Sign in with Apple in the iOS app.')).toBeTruthy()
  })

  it('shows Connecting while native iOS Apple authentication is pending', async () => {
    nativePlatform.value = 'ios'
    mockRequestAppleSignInToken.mockImplementation(() => new Promise(() => undefined))

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    await userEvent.click(screen.getByRole('button', { name: 'Continue with Apple' }))

    expect((await screen.findByRole('status')).textContent).toBe('Connecting...')
    expect(screen.getByRole('heading', { name: 'Connecting...' })).toBeTruthy()
  })

  it('offers actionable alternatives when a native iOS Apple account is disabled', async () => {
    nativePlatform.value = 'ios'
    mockRequestAppleSignInToken.mockResolvedValue({
      idToken: 'apple-identity-token-123',
    })
    mockLoginWithApple.mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 403,
        data: {
          detail: 'Please contact your administrator or support to request reactivation or Signin with another account or Create a New Account',
        },
      },
    })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    await userEvent.click(screen.getByRole('button', { name: 'Continue with Apple' }))

    const notice = await screen.findByRole('alert')
    expect(notice.textContent).toContain('Account access is disabled')
    expect(screen.getByRole('link', { name: 'Contact Support' }).getAttribute('href')).toBe('/customer-service')
    expect(screen.getByRole('link', { name: 'Create New Account' }).getAttribute('href')).toBe('/register')

    await userEvent.click(screen.getByRole('button', { name: 'Use Another Account' }))

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByPlaceholderText('Email or username')).toBeTruthy()
    expect(screen.getByPlaceholderText('Password')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Log In' })).toBeTruthy()
  })

  it('links to the public service and dispute policies from the login page', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    expect(screen.getByRole('link', { name: 'Fees' }).getAttribute('href')).toBe('/fees')
    expect(screen.getByRole('link', { name: 'Returns & Refunds' }).getAttribute('href')).toBe('/return-refund-policy')
    expect(screen.getByRole('link', { name: 'Customer Service' }).getAttribute('href')).toBe('/customer-service')
    expect(screen.getByRole('link', { name: 'Dispute Resolution' }).getAttribute('href')).toBe('/dispute-resolution')
  })

  it('defaults free FILSCORE access to the Financial Health Journey page', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    expect(screen.getByRole('link', { name: /access filscore free/i }).getAttribute('href')).toBe(
      '/financial-health-journey',
    )
  })

  it('opens Build Profile after a first login succeeds', async () => {
    window.localStorage.setItem('fms:journey:minimized', '1')
    window.localStorage.setItem('fms:journey:do-not-show', '1')
    mockLogin.mockResolvedValue({
      user: {
        id: 8,
        username: 'email-user',
        email: 'email-user@example.com',
        role: 'subscriber_borrower',
        roles: ['subscriber_borrower'],
        permissions: [],
        isActive: true,
        createdAt: '2026-07-10T00:00:00Z',
        updatedAt: '2026-07-10T00:00:00Z',
        lastLoginAt: null,
        totalLoginCount: 1,
      },
    })

    render(
      <MemoryRouter initialEntries={['/login?redirect=%2Flending-scorecard']}>
        <LoginPage />
      </MemoryRouter>
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Other Email' }))
    await user.type(screen.getByPlaceholderText('Email or username'), 'email-user@example.com')
    await user.type(screen.getByPlaceholderText('Password'), 'password123')
    await user.click(screen.getByRole('checkbox', { name: /remember me/i }))
    await user.click(screen.getByRole('button', { name: 'Log In' }))

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith({
        username: 'email-user@example.com',
        password: 'password123',
        rememberMe: true,
        primaryUse: 'ALL',
      })
      expect(window.localStorage.getItem('fms:journey:minimized')).toBeNull()
      expect(window.localStorage.getItem('fms:journey:do-not-show')).toBeNull()
      expect(mockNavigate).toHaveBeenCalledWith('/build-profile', { replace: true })
    })
  })

  it.each([
    ['Loan', 'LOAN', '/lending-scorecard/filscore'],
    ['Wealth Management', 'WEALTH_MANAGEMENT', '/net-worth-positioning'],
    ['Insurance', 'INSURANCE', '/life-protect'],
    ['Budget', 'BUDGET', '/budget-expense-tracker'],
    ['All', 'ALL', '/financial-health-summary'],
  ] as const)('opens the %s destination for a completed profile', async (label, primaryUse, destination) => {
    mockLogin.mockResolvedValue({
      user: {
        id: 8,
        username: 'email-user',
        email: 'email-user@example.com',
        role: 'subscriber_borrower',
        roles: ['subscriber_borrower'],
        permissions: [],
        isActive: true,
        createdAt: '2026-07-10T00:00:00Z',
        updatedAt: '2026-07-10T00:00:00Z',
        lastLoginAt: null,
        primaryUse,
        buildProfileComplete: true,
      },
    })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('radio', { name: label }))
    await user.click(screen.getByRole('button', { name: 'Other Email' }))
    await user.type(screen.getByPlaceholderText('Email or username'), 'email-user@example.com')
    await user.type(screen.getByPlaceholderText('Password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Log In' }))

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith({
        username: 'email-user@example.com',
        password: 'password123',
        rememberMe: false,
        primaryUse,
      })
      expect(mockNavigate).toHaveBeenCalledWith(destination, { replace: true })
    })
  })

  it('allows an expired trial user to continue to the app', async () => {
    mockLogin.mockResolvedValue({
      user: {
        id: 12,
        username: 'expired-user',
        email: 'expired@example.com',
        role: 'subscriber_borrower',
        roles: ['subscriber_borrower'],
        permissions: [],
        isActive: true,
        accessState: 'EXPIRED',
        paymentRequired: true,
        createdAt: '2026-07-10T00:00:00Z',
        updatedAt: '2026-07-10T00:00:00Z',
        lastLoginAt: null,
      },
    })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Other Email' }))
    await user.type(screen.getByPlaceholderText('Email or username'), 'expired@example.com')
    await user.type(screen.getByPlaceholderText('Password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Log In' }))

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/financial-health-summary', { replace: true })
    })
  })

  it('moves an email account to registration only after login reports that it is missing', async () => {
    mockLogin.mockRejectedValue({
      response: {
        status: 404,
        data: {
          detail: 'Account not found. Continue to registration.',
        },
      },
    })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Other Email' }))
    await user.type(screen.getByPlaceholderText('Email or username'), 'new-user@example.com')
    await user.type(screen.getByPlaceholderText('Password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Log In' }))

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/register', {
        replace: true,
        state: {
          registrationMethod: 'email',
          email: 'new-user@example.com',
          primaryUse: 'ALL',
        },
      })
    })
  })

  it('shows a signing-in overlay while email authentication is pending and closes it on failure', async () => {
    let rejectLogin: (reason?: unknown) => void = () => undefined
    mockLogin.mockImplementation(() => new Promise((_resolve, reject) => {
      rejectLogin = reject
    }))

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Other Email' }))
    await user.type(screen.getByPlaceholderText('Email or username'), 'email-user@example.com')
    await user.type(screen.getByPlaceholderText('Password'), 'incorrect-password')
    await user.click(screen.getByRole('button', { name: 'Log In' }))

    expect(screen.getByRole('dialog', { name: 'Signing you in' })).toBeTruthy()

    rejectLogin(new Error('Invalid credentials'))

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Signing you in' })).toBeNull()
      expect(screen.getByText('Unable to sign in right now.')).toBeTruthy()
    })
  })

  it('does not render an HTML gateway response as a login error', async () => {
    mockLogin.mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 502,
        data: '<html><body><h1>502 Bad Gateway</h1></body></html>',
      },
    })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Other Email' }))
    await user.type(screen.getByPlaceholderText('Email or username'), 'email-user@example.com')
    await user.type(screen.getByPlaceholderText('Password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Log In' }))

    await waitFor(() => {
      expect(screen.getByText('Unable to sign in right now.')).toBeTruthy()
    })
    expect(screen.queryByText(/<html>/i)).toBeNull()
  })

  it('returns an existing Apple user to financial health summary', async () => {
    mockRequestAppleSignInToken.mockResolvedValue({
      idToken: 'apple-identity-token-123',
    })
    mockLoginWithApple.mockResolvedValue({
      token: 'access-token-xyz',
      refreshToken: 'refresh-token-xyz',
      user: {
        id: 9,
        username: 'apple-user',
        email: 'apple-user@example.com',
        role: 'subscriber_lender',
        roles: ['subscriber_lender'],
        permissions: [],
        isActive: true,
        createdAt: '2026-07-10T00:00:00Z',
        updatedAt: '2026-07-10T00:00:00Z',
        lastLoginAt: null,
        totalLoginCount: 2,
      },
    })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    await userEvent.click(screen.getByRole('button', { name: /continue with apple/i }))

    await waitFor(() => {
      expect(mockRequestAppleSignInToken).toHaveBeenCalledWith({
        clientId: 'com.quantech.filscore.web',
        iosClientId: 'com.quantech.filscore',
        redirectURI: `${window.location.origin}/auth/apple/callback`,
      })
    })

    expect(mockLoginWithApple).toHaveBeenCalledWith({
      idToken: 'apple-identity-token-123',
      rememberMe: false,
      primaryUse: 'ALL',
    })

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/financial-health-summary', { replace: true })
    })
  })

  it('allows an expired Apple trial user to continue to the app', async () => {
    mockRequestAppleSignInToken.mockResolvedValue({
      idToken: 'apple-identity-token-123',
    })
    mockLoginWithApple.mockResolvedValue({
      token: 'access-token-xyz',
      refreshToken: 'refresh-token-xyz',
      user: {
        id: 9,
        username: 'apple-user',
        email: 'apple-user@example.com',
        role: 'subscriber_lender',
        roles: ['subscriber_lender'],
        permissions: [],
        isActive: true,
        accessState: 'EXPIRED',
        paymentRequired: true,
        createdAt: '2026-07-10T00:00:00Z',
        updatedAt: '2026-07-10T00:00:00Z',
        lastLoginAt: null,
      },
    })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    await userEvent.click(screen.getByRole('button', { name: /continue with apple/i }))

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/financial-health-summary', { replace: true })
    })
  })

  it('moves first-time Apple users to registration when account type selection is required', async () => {
    mockRequestAppleSignInToken.mockResolvedValue({
      idToken: 'apple-identity-token-123',
    })
    mockLoginWithApple.mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 400,
        data: {
          detail: 'Select borrower or lender for first-time Apple sign-in',
        },
      },
    })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    await userEvent.click(screen.getByRole('button', { name: /continue with apple/i }))

    await waitFor(() => {
      expect(mockRequestAppleSignInToken).toHaveBeenCalledTimes(1)
      expect(mockLoginWithApple).toHaveBeenCalledWith({
        idToken: 'apple-identity-token-123',
        rememberMe: false,
        primaryUse: 'ALL',
      })
    })

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/register', {
        replace: true,
        state: { socialProvider: 'apple', primaryUse: 'ALL' },
      })
    })
  })

  it('moves first-time Google users to registration when account type selection is required', async () => {
    mockLoginWithGoogle.mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 400,
        data: {
          detail: 'Select borrower or lender for first-time Google sign-in',
        },
      },
    })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    await userEvent.click(screen.getByRole('button', { name: /continue with google/i }))

    await waitFor(() => {
      expect(mockLoginWithGoogle).toHaveBeenCalledWith({
        idToken: 'google-identity-token-123',
        platform: 'web',
        rememberMe: false,
        primaryUse: 'ALL',
      })
      expect(mockNavigate).toHaveBeenCalledWith('/register', {
        replace: true,
        state: { socialProvider: 'google', primaryUse: 'ALL' },
      })
    })
  })

  it('shows legacy expired-trial backend errors without redirecting the user', async () => {
    mockRequestAppleSignInToken.mockResolvedValue({
      idToken: 'apple-identity-token-123',
    })
    mockLoginWithApple.mockRejectedValue({
      response: {
        status: 403,
        data: {
          detail: 'Account expired due to non-payment. Complete payment to reactivate access.',
        },
      },
    })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    )

    await userEvent.click(screen.getByRole('button', { name: /continue with apple/i }))

    await waitFor(() => {
      expect(screen.getByText('Account expired due to non-payment. Complete payment to reactivate access.')).toBeTruthy()
    })
    expect(mockNavigate).not.toHaveBeenCalled()
  })
})
