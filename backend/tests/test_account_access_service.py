from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from app.services.account_access_service import (
    configure_new_account_access,
    get_account_access_state,
)


def test_new_account_receives_permanent_free_access():
    user = SimpleNamespace(
        account_access_expires_at=datetime(2026, 12, 12, tzinfo=timezone.utc),
        subscription=None,
        is_active=False,
        account_status="PENDING",
    )

    configure_new_account_access(user)
    state = get_account_access_state(user)

    assert user.account_access_expires_at is None
    assert user.is_active is True
    assert user.account_status == "ACTIVE"
    assert state["access_state"] == "FREE"
    assert state["payment_required"] is False


def test_legacy_trial_expiry_does_not_limit_free_access():
    expires_at = datetime(2026, 12, 12, 12, tzinfo=timezone.utc)
    user = SimpleNamespace(account_access_expires_at=expires_at, subscription=None)

    state = get_account_access_state(user, expires_at)

    assert state["access_state"] == "FREE"
    assert state["trial_expires_at"] is None
    assert state["payment_required"] is False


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