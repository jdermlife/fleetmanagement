import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AccessRedirectAlert, {
  CREATE_ACCOUNT_REQUIRED_MESSAGE,
  PAID_ACCESS_REQUIRED_MESSAGE,
} from '../src/components/auth/AccessRedirectAlert'

function CurrentLocation() {
  const location = useLocation()
  return <div>{`${location.pathname}${location.search}`}</div>
}

describe('AccessRedirectAlert', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('asks an unauthenticated user to create an account before redirecting to login', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined)

    render(
      <MemoryRouter initialEntries={['/reports-statements?month=2026-12']}>
        <Routes>
          <Route
            path="/reports-statements"
            element={(
              <AccessRedirectAlert
                destination="login"
                message={CREATE_ACCOUNT_REQUIRED_MESSAGE}
              />
            )}
          />
          <Route path="/login" element={<CurrentLocation />} />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(alert).toHaveBeenCalledWith(CREATE_ACCOUNT_REQUIRED_MESSAGE)
    })
    expect(screen.getByText('/login?redirect=%2Freports-statements%3Fmonth%3D2026-12')).toBeTruthy()
  })

  it('asks an unpaid account to pay before redirecting to subscription payment', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined)

    render(
      <MemoryRouter initialEntries={['/lending-scorecard']}>
        <Routes>
          <Route
            path="/lending-scorecard"
            element={(
              <AccessRedirectAlert
                destination="payment"
                message={PAID_ACCESS_REQUIRED_MESSAGE}
              />
            )}
          />
          <Route path="/subscription-payment" element={<CurrentLocation />} />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(alert).toHaveBeenCalledWith(PAID_ACCESS_REQUIRED_MESSAGE)
    })
    expect(screen.getByText('/subscription-payment?redirect=%2Flending-scorecard')).toBeTruthy()
  })
})
