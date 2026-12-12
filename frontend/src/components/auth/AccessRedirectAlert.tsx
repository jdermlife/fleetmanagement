import { useEffect, useRef, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export const CREATE_ACCOUNT_REQUIRED_MESSAGE = 'Please create an account'
export const PAID_ACCESS_REQUIRED_MESSAGE = 'A paid subscription is required to access this page.'

interface AccessRedirectAlertProps {
  children?: ReactNode
  destination: 'login' | 'payment'
  message: string
  paymentPath?: string
}

export default function AccessRedirectAlert({
  children,
  destination,
  message,
  paymentPath = '/subscription-payment',
}: AccessRedirectAlertProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const hasRedirected = useRef(false)

  useEffect(() => {
    if (hasRedirected.current) {
      return
    }

    hasRedirected.current = true
    const redirectPath = encodeURIComponent(`${location.pathname}${location.search}`)
    const target = destination === 'login'
      ? `/login?redirect=${redirectPath}`
      : `${paymentPath}${paymentPath.includes('?') ? '&' : '?'}redirect=${redirectPath}`

    window.alert(message)
    navigate(target, { replace: true })
  }, [destination, location.pathname, location.search, message, navigate, paymentPath])

  return children ?? (
    <div className="card" role="status">
      {message}
    </div>
  )
}
