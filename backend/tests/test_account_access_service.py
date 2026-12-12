from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from app.services.account_access_service import (
    TRIAL_GRACE_HOURS,
    get_account_access_state,
)


def test_trial_expires_without_a_post_expiry_grace_period():
    expires_at = datetime(2026, 12, 12, 12, tzinfo=timezone.utc)
    user = SimpleNamespace(account_access_expires_at=expires_at, subscription=None)

    state = get_account_access_state(user, expires_at)

    assert TRIAL_GRACE_HOURS == 0
    assert state["access_state"] == "EXPIRED"
    assert state["grace_expires_at"] == expires_at
    assert state["payment_required"] is True


def test_active_paid_subscription_keeps_paid_access():
    now = datetime(2026, 12, 12, 12, tzinfo=timezone.utc)
    subscription = SimpleNamespace(status="ACTIVE", subscription_type="PAID")
    user = SimpleNamespace(
        account_access_expires_at=now + timedelta(days=31),
        subscription=subscription,
    )

    state = get_account_access_state(user, now)

    assert state["access_state"] == "PAID"
    assert state["payment_required"] is False