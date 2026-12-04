import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import PaidSubscriptionNotice, {
  PAID_SUBSCRIPTION_NOTICE,
} from '../src/components/subscriptions/PaidSubscriptionNotice'

describe('PaidSubscriptionNotice', () => {
  it('renders the standard grayscale paid-access message', () => {
    render(<PaidSubscriptionNotice />)

    const notice = screen.getByRole('status')
    expect(notice.textContent).toBe(PAID_SUBSCRIPTION_NOTICE)
    expect(notice.classList.contains('paid-subscription-notice')).toBe(true)
  })
})
