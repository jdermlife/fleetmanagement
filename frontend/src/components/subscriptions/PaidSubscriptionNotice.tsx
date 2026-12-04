export const PAID_SUBSCRIPTION_NOTICE =
  'Kindly check access. For Paid Subscription only'

interface PaidSubscriptionNoticeProps {
  className?: string
}

export default function PaidSubscriptionNotice({
  className = '',
}: PaidSubscriptionNoticeProps) {
  return (
    <small
      className={`paid-subscription-notice${className ? ` ${className}` : ''}`}
      role="status"
    >
      {PAID_SUBSCRIPTION_NOTICE}
    </small>
  )
}
