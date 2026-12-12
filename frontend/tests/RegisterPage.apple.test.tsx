import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const {
  mockCreateFreeSubscription,
  mockListPublicSubscriptionPlans,
  mockNavigate,
  mockRegister,
  mockRequestAppleSignInToken,
  mockLoginWithApple,
} = vi.hoisted(() => ({
  mockCreateFreeSubscription: vi.fn(),
  mockListPublicSubscriptionPlans: vi.fn(),
  mockNavigate: vi.fn(),
  mockRegister: vi.fn(),
  mockRequestAppleSignInToken: vi.fn(),
  mockLoginWithApple: vi.fn(),
}))
const nativePlatform = vi.hoisted(() => ({ value: 'web' }))

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => nativePlatform.value,
    isNativePlatform: () => nativePlatform.value !== 'web',
  },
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

vi.mock('@react-oauth/google', () => ({
  GoogleLogin: () => <button type="button">Sign up with Google</button>,
}))

vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: ({ onSuccess }: { onSuccess?: (token: string) => void }) => (
    <button type="button" onClick={() => onSuccess?.('turnstile-token-123')}>
      Complete security verification
    </button>
  ),
}))

vi.mock('../src/api', () => ({
  createFreeSubscription: mockCreateFreeSubscription,
  getErrorMessage: (_error: unknown, fallback: string) => fallback,
  listPublicSubscriptionPlans: mockListPublicSubscriptionPlans,
  login: vi.fn(),
  loginWithGoogle: vi.fn(),
  loginWithApple: mockLoginWithApple,
  register: mockRegister,
}))

import RegisterPage from '../src/pages/auth/RegisterPage'

async function completeAppleRegistrationChoices() {
  const user = userEvent.setup()
  const consentBoxes = screen.getAllByRole('checkbox')

  await user.click(consentBoxes[0])
  await user.click(consentBoxes[1])
  const singleProfile = screen.queryByRole('radio', { name: /subscriber single profile/i })
  if (singleProfile) {
    await user.click(singleProfile)
  }
  await user.click(screen.getByRole('checkbox', { name: /i consent to filscore sharing my financial profile/i }))

  return user
}

describe('RegisterPage Apple sign-up', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
  })

  beforeEach(() => {
    nativePlatform.value = 'web'
    vi.stubEnv('VITE_APPLE_CLIENT_ID', 'com.quantech.filscore.web')
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'turnstile-site-key')
    mockNavigate.mockReset()
    mockCreateFreeSubscription.mockReset()
    mockCreateFreeSubscription.mockResolvedValue({})
    mockListPublicSubscriptionPlans.mockReset()
    mockListPublicSubscriptionPlans.mockResolvedValue([
      { id: 2, plan_code: 'SINGLE_PROFILE' },
    ])
    mockRegister.mockReset()
    mockRegister.mockResolvedValue({
      token: 'registration-access-token',
      refreshToken: 'registration-refresh-token',
      user: { id: 10, role: 'subscriber_borrower' },
    })
    mockRequestAppleSignInToken.mockReset()
    mockLoginWithApple.mockReset()
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      clear: () => values.clear(),
      getItem: (key: string) => values.get(key) ?? null,
      key: (index: number) => Array.from(values.keys())[index] ?? null,
      get length() { return values.size },
      removeItem: (key: string) => values.delete(key),
      setItem: (key: string, value: string) => values.set(key, value),
    })
  })

  it('shows Apple validation feedback beside the Apple button', async () => {
    render(
      <MemoryRouter initialEntries={['/register']}>
        <RegisterPage />
      </MemoryRouter>
    )

    const appleButton = screen.getByRole('button', { name: 'Sign up with Apple' })
    await userEvent.click(appleButton)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('Review and accept the terms and privacy disclosures to continue.')
    expect(appleButton.closest('.auth-panel')?.contains(alert)).toBe(true)
    expect(mockRequestAppleSignInToken).not.toHaveBeenCalled()
  })

  it('defaults to Single Profile and allows Multiple Profile selection', async () => {
    render(
      <MemoryRouter initialEntries={['/register']}>
        <RegisterPage />
      </MemoryRouter>
    )

    const singleProfile = screen.getByRole('radio', { name: /subscriber single profile/i })
    const multipleProfile = screen.getByRole('radio', { name: /subscriber multiple profile/i })

    expect((singleProfile as HTMLInputElement).checked).toBe(true)
    expect((multipleProfile as HTMLInputElement).checked).toBe(false)
  expect((multipleProfile as HTMLInputElement).disabled).toBe(false)

  await userEvent.click(multipleProfile)

  expect((singleProfile as HTMLInputElement).checked).toBe(false)
  expect((multipleProfile as HTMLInputElement).checked).toBe(true)
  })

  it('opens email registration when routed from Other Email', () => {
    render(
      <MemoryRouter
        initialEntries={[{
          pathname: '/register',
          state: {
            registrationMethod: 'email',
            email: 'new-user@example.com',
          },
        }]}
      >
        <RegisterPage />
      </MemoryRouter>
    )

    expect(screen.getByRole('textbox', { name: /username/i })).toBeTruthy()
    expect((screen.getByRole('textbox', { name: /^email/i }) as HTMLInputElement).value).toBe('new-user@example.com')
    expect(screen.queryByRole('button', { name: 'Other Email' })).toBeNull()
  })

  it('hides Google and other email registration on iOS', () => {
    nativePlatform.value = 'ios'

    render(
      <MemoryRouter
        initialEntries={[{
          pathname: '/register',
          state: {
            registrationMethod: 'email',
            email: 'new-user@example.com',
          },
        }]}
      >
        <RegisterPage />
      </MemoryRouter>
    )

    expect(screen.queryByText('Google Account')).toBeNull()
    expect(screen.queryByRole('button', { name: /sign up with google/i })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Other Email' })).toBeNull()
    expect(screen.queryByRole('radio', { name: /subscriber single profile/i })).toBeNull()
    expect(screen.queryByRole('radio', { name: /subscriber multiple profile/i })).toBeNull()
    expect(screen.queryByRole('radio', { name: /free\s*trial for 2 days/i })).toBeNull()
    expect(screen.queryByRole('radio', { name: /starter\s*php 160\.00 per month/i })).toBeNull()
    expect(screen.queryByLabelText('Username')).toBeNull()
    expect(screen.queryByLabelText('Email')).toBeNull()
    expect(screen.getByText('Use Sign in with Apple in the iOS app.')).toBeTruthy()
  })

  it('allows the Starter subscription plan to be selected', async () => {
    render(
      <MemoryRouter initialEntries={['/register']}>
        <RegisterPage />
      </MemoryRouter>
    )

    const freePlan = screen.getByRole('radio', { name: /free\s*trial for 2 days/i })
    const starterPlan = screen.getByRole('radio', { name: /starter\s*php 160\.00 per month/i })

    expect((freePlan as HTMLInputElement).checked).toBe(true)
    expect((starterPlan as HTMLInputElement).checked).toBe(false)

    await userEvent.click(starterPlan)

    expect((freePlan as HTMLInputElement).checked).toBe(false)
    expect((starterPlan as HTMLInputElement).checked).toBe(true)
  })

  it('routes a paid registration to payment without activating the free trial', async () => {
    mockRequestAppleSignInToken.mockResolvedValue({ idToken: 'apple-identity-token-123' })
    mockLoginWithApple.mockResolvedValue({
      user: { id: 9, role: 'subscriber_borrower' },
    })
    render(
      <MemoryRouter initialEntries={['/register']}>
        <RegisterPage />
      </MemoryRouter>
    )

    const user = await completeAppleRegistrationChoices()
    await user.click(screen.getByRole('radio', { name: /starter\s*php 160\.00 per month/i }))
    await user.click(screen.getByRole('button', { name: 'Sign up with Apple' }))

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/subscription-payment?planId=2', { replace: true })
    })
    expect(mockCreateFreeSubscription).not.toHaveBeenCalled()
  })

  it('orders Apple before Google and reveals credential fields from Other Email', async () => {
    render(
      <MemoryRouter initialEntries={['/register']}>
        <RegisterPage />
      </MemoryRouter>
    )

    const appleLabel = screen.getByText('Apple Account')
    const googleLabel = screen.getByText('Google Account')
    const otherEmailButton = screen.getByRole('button', { name: /other email/i })

    expect(appleLabel.compareDocumentPosition(googleLabel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(googleLabel.parentElement?.querySelector('.register-google-button-preview')).toBeTruthy()
    expect(otherEmailButton.classList.contains('register-provider-button')).toBe(true)
    expect(screen.queryByLabelText('Username')).toBeNull()
    expect(screen.queryByLabelText('Email')).toBeNull()
    expect(screen.queryByLabelText('Cellphone Number')).toBeNull()
    expect(screen.queryByLabelText('Password')).toBeNull()
    expect(screen.queryByLabelText('Confirm password')).toBeNull()

    await userEvent.click(otherEmailButton)

    expect(screen.getByLabelText('Username')).toBeTruthy()
    expect(screen.getByLabelText('Email')).toBeTruthy()
    expect(screen.getByLabelText('Cellphone Number')).toBeTruthy()
    expect(screen.getByLabelText('Password')).toBeTruthy()
    expect(screen.getByLabelText('Confirm password')).toBeTruthy()
    expect(screen.getByRole('button', { name: /create account/i })).toBeTruthy()
  })

  it('uses the authenticated registration response without a second password login', async () => {
    render(
      <MemoryRouter initialEntries={['/register']}>
        <RegisterPage />
      </MemoryRouter>
    )

    const user = userEvent.setup()
    const consentBoxes = screen.getAllByRole('checkbox')
    await user.click(consentBoxes[0])
    await user.click(consentBoxes[1])
    await user.click(screen.getByRole('radio', { name: /subscriber multiple profile/i }))
    await user.click(screen.getByRole('button', { name: /other email/i }))
    await user.type(screen.getByLabelText('Username'), 'new-user')
    await user.type(screen.getByLabelText('Email'), 'new-user@example.com')
    await user.type(screen.getByLabelText('Cellphone Number'), '09171234567')
    await user.type(screen.getByLabelText('Password'), 'password123')
    await user.type(screen.getByLabelText('Confirm password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Complete security verification' }))
    await user.click(screen.getByRole('button', { name: 'Create Account' }))

    await waitFor(() => {
      expect(mockRegister).toHaveBeenCalledWith({
        username: 'new-user',
        email: 'new-user@example.com',
        password: 'password123',
        subscriberType: 'lender',
        lenderDataSharingConsent: false,
        primaryUse: 'ALL',
        turnstileToken: 'turnstile-token-123',
      })
      expect(mockNavigate).toHaveBeenCalledWith('/build-profile', { replace: true })
    })
  })

  it('shows legacy expired-trial errors without redirecting the user', async () => {
    mockRequestAppleSignInToken.mockResolvedValue({ idToken: 'apple-identity-token-123' })
    mockLoginWithApple.mockRejectedValue({
      response: {
        status: 403,
        data: {
          detail: 'Account expired due to non-payment. Complete payment to reactivate access.',
        },
      },
    })

    render(
      <MemoryRouter initialEntries={['/register']}>
        <RegisterPage />
      </MemoryRouter>
    )

    const user = await completeAppleRegistrationChoices()
    await user.click(screen.getByRole('button', { name: 'Sign up with Apple' }))

    await waitFor(() => {
      expect(screen.getByText('Account expired due to non-payment. Complete payment to reactivate access.')).toBeTruthy()
    })
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('shows the iOS-specific Apple timeout message', async () => {
    nativePlatform.value = 'ios'
    mockRequestAppleSignInToken.mockResolvedValue({ idToken: 'apple-identity-token-123' })
    mockLoginWithApple.mockRejectedValue(Object.assign(
      new Error('timeout of 30000ms exceeded'),
      { code: 'ECONNABORTED' },
    ))

    render(
      <MemoryRouter initialEntries={['/register']}>
        <RegisterPage />
      </MemoryRouter>
    )

    const user = await completeAppleRegistrationChoices()
    await user.click(screen.getByRole('button', { name: 'Sign up with Apple' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent?.replace(/\s+/g, ' ')).toBe(
      'Apple sign-up is taking longer than expected. Please check your connection and try again. Your account may have been created.',
    )
  })

  it('uses Borrower and Free Trial defaults when iOS options are hidden', async () => {
    nativePlatform.value = 'ios'
    mockRequestAppleSignInToken.mockResolvedValue({ idToken: 'apple-identity-token-123' })
    mockLoginWithApple.mockResolvedValue({
      user: { id: 9, role: 'subscriber_borrower' },
    })

    render(
      <MemoryRouter initialEntries={['/register']}>
        <RegisterPage />
      </MemoryRouter>
    )

    const user = await completeAppleRegistrationChoices()
    await user.click(screen.getByRole('button', { name: 'Sign up with Apple' }))

    await waitFor(() => {
      expect(mockLoginWithApple).toHaveBeenCalledWith({
        idToken: 'apple-identity-token-123',
        subscriberType: 'borrower',
        lenderDataSharingConsent: true,
        primaryUse: 'ALL',
      })
      expect(mockCreateFreeSubscription).toHaveBeenCalledWith({ user_id: 9 })
    })
  })

  it('shows Connecting throughout pending native iOS Apple registration', async () => {
    nativePlatform.value = 'ios'
    mockRequestAppleSignInToken.mockImplementation(() => new Promise(() => undefined))

    render(
      <MemoryRouter initialEntries={['/register']}>
        <RegisterPage />
      </MemoryRouter>
    )

    const user = await completeAppleRegistrationChoices()
    await user.click(screen.getByRole('button', { name: 'Sign up with Apple' }))

    expect((await screen.findByRole('status')).textContent).toBe('Connecting...')
    expect((screen.getByRole('button', { name: 'Sign up with Apple' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('keeps the original timeout detail outside iOS', async () => {
    mockRequestAppleSignInToken.mockResolvedValue({ idToken: 'apple-identity-token-123' })
    mockLoginWithApple.mockRejectedValue(new Error('timeout of 30000ms exceeded'))

    render(
      <MemoryRouter initialEntries={['/register']}>
        <RegisterPage />
      </MemoryRouter>
    )

    const user = await completeAppleRegistrationChoices()
    await user.click(screen.getByRole('button', { name: 'Sign up with Apple' }))

    expect((await screen.findByRole('alert')).textContent).toBe('timeout of 30000ms exceeded')
  })

  it('exchanges the Apple token after all registration choices are completed', async () => {
    window.localStorage.setItem('fms:journey:minimized', '1')
    window.localStorage.setItem('fms:journey:do-not-show', '1')
    mockRequestAppleSignInToken.mockResolvedValue({ idToken: 'apple-identity-token-123' })
    mockLoginWithApple.mockResolvedValue({
      user: {
        id: 9,
        role: 'subscriber_borrower',
      },
    })

    render(
      <MemoryRouter initialEntries={['/register']}>
        <RegisterPage />
      </MemoryRouter>
    )

    const user = await completeAppleRegistrationChoices()
    await user.click(screen.getByRole('button', { name: 'Sign up with Apple' }))

    await waitFor(() => {
      expect(mockRequestAppleSignInToken).toHaveBeenCalledWith({
        clientId: 'com.quantech.filscore.web',
        iosClientId: 'com.quantech.filscore',
        redirectURI: `${window.location.origin}/auth/apple/callback`,
      })
    })
    expect(mockLoginWithApple).toHaveBeenCalledWith({
      idToken: 'apple-identity-token-123',
      subscriberType: 'borrower',
      lenderDataSharingConsent: true,
      primaryUse: 'ALL',
    })
    expect(window.localStorage.getItem('fms:journey:minimized')).toBeNull()
    expect(window.localStorage.getItem('fms:journey:do-not-show')).toBeNull()
    expect(mockNavigate).toHaveBeenCalledWith('/build-profile', { replace: true })
  })
})
