import type { ReactNode } from 'react'

import {
  SUBSCRIBER_BORROWER_ROLE,
  SUBSCRIBER_LENDER_ROLE,
  SUBSCRIBER_ROLE,
} from '../../authRoles'
import { useAuthorization } from '../../hooks/useAuthorization'
import AccessRedirectAlert, {
  CREATE_ACCOUNT_REQUIRED_MESSAGE,
  PAID_ACCESS_REQUIRED_MESSAGE,
} from './AccessRedirectAlert'

interface ProtectedRouteProps {
  children: ReactNode
  roles?: string[]
  permissions?: string[]
}

export default function ProtectedRoute({
  children,
  roles = [],
  permissions = [],
}: ProtectedRouteProps) {
  const { isLoading, isAuthenticated, hasAnyRole, hasAnyPermission } = useAuthorization()

  if (isLoading) {
    return <div className="card">Checking access...</div>
  }

  if (!isAuthenticated) {
    return (
      <AccessRedirectAlert
        destination="login"
        message={CREATE_ACCOUNT_REQUIRED_MESSAGE}
      />
    )
  }

  if (!hasAnyRole(roles) || !hasAnyPermission(permissions)) {
    const requiresSubscriberRole = roles.some((role) => [
      SUBSCRIBER_ROLE,
      SUBSCRIBER_LENDER_ROLE,
      SUBSCRIBER_BORROWER_ROLE,
    ].includes(role))

    if (requiresSubscriberRole) {
      return (
        <AccessRedirectAlert
          destination="payment"
          message={PAID_ACCESS_REQUIRED_MESSAGE}
          paymentPath="/subscription/payment?plan=multiple"
        />
      )
    }

    return (
      <div className="card">
        <h2>Access Denied</h2>
        <p>Your account does not have permission to access this page.</p>
      </div>
    )
  }

  return <>{children}</>
}
