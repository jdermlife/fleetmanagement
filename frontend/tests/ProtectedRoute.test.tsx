import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SUBSCRIBER_ROLE } from '../src/authRoles'

const mockAuthorization = vi.hoisted(() => vi.fn())

vi.mock('../src/hooks/useAuthorization', () => ({
  useAuthorization: mockAuthorization,
}))

import ProtectedRoute from '../src/components/auth/ProtectedRoute'
import {
  CREATE_ACCOUNT_REQUIRED_MESSAGE,
  PAID_ACCESS_REQUIRED_MESSAGE,
} from '../src/components/auth/AccessRedirectAlert'

function CurrentLocation() {
  const location = useLocation()
  return <div>{`${location.pathname}${location.search}`}</div>
}

describe('ProtectedRoute access redirects', () => {
  beforeEach(() => {
    vi.spyOn(window, 'alert').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('alerts and redirects an unauthenticated visitor to login', async () => {
    mockAuthorization.mockReturnValue({
      isLoading: false,
      isAuthenticated: false,
      hasAnyRole: vi.fn(),
      hasAnyPermission: vi.fn(),
    })

    render(
      <MemoryRouter initialEntries={['/reports-statements']}>
        <Routes>
          <Route
            path="/reports-statements"
            element={<ProtectedRoute><div>Protected report</div></ProtectedRoute>}
          />
          <Route path="/login" element={<CurrentLocation />} />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(window.alert).toHaveBeenCalledWith(CREATE_ACCOUNT_REQUIRED_MESSAGE)
    })
    expect(screen.getByText('/login?redirect=%2Freports-statements')).toBeTruthy()
  })

  it('alerts and redirects an unpaid subscriber route to its payment page', async () => {
    mockAuthorization.mockReturnValue({
      isLoading: false,
      isAuthenticated: true,
      hasAnyRole: vi.fn(() => false),
      hasAnyPermission: vi.fn(() => true),
    })

    render(
      <MemoryRouter initialEntries={['/premium-report']}>
        <Routes>
          <Route
            path="/premium-report"
            element={(
              <ProtectedRoute roles={[SUBSCRIBER_ROLE]}>
                <div>Premium report</div>
              </ProtectedRoute>
            )}
          />
          <Route path="/subscription/payment" element={<CurrentLocation />} />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(window.alert).toHaveBeenCalledWith(PAID_ACCESS_REQUIRED_MESSAGE)
    })
    expect(screen.getByText('/subscription/payment?plan=multiple&redirect=%2Fpremium-report')).toBeTruthy()
  })
})
