from __future__ import annotations

from datetime import datetime, timedelta, timezone
import os

from app.models.users import User

PAID_VALIDITY_DAYS = int(os.getenv("ACCOUNT_PAID_VALIDITY_DAYS", "31"))
DISABLED_ACCOUNT_NOTICE = (
    "Please contact your administrator or support to request reactivation or "
    "Signin with another account or Create a New Account"
)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def configure_new_account_access(user: User, now: datetime | None = None) -> None:
    user.account_access_expires_at = None
    user.is_active = True
    if not user.account_status or user.account_status.upper() in {"PENDING", "SUSPENDED"}:
        user.account_status = "ACTIVE"


def renew_account_access_after_payment(user: User, paid_at: datetime | None = None) -> None:
    effective_paid_at = paid_at or _utc_now()
    user.account_access_expires_at = effective_paid_at + timedelta(days=PAID_VALIDITY_DAYS)
    user.is_active = True
    user.account_status = "ACTIVE"


def has_verified_paid_access(user: User) -> bool:
    subscription = getattr(user, "subscription", None)
    return bool(
        subscription
        and (getattr(subscription, "status", "") or "").upper() == "ACTIVE"
        and (getattr(subscription, "subscription_type", "") or "").upper()
        in {"PAID", "LIFETIME"}
    )


def get_account_access_state(user: User, now: datetime | None = None) -> dict[str, object]:
    current_time = now or _utc_now()
    expires_at = user.account_access_expires_at
    paid_access = has_verified_paid_access(user)

    if not paid_access:
        return {
            "access_state": "FREE",
            "trial_expires_at": None,
            "grace_expires_at": None,
            "reminder_visible": False,
            "payment_required": False,
        }

    if expires_at is None:
        return {
            "access_state": "PAID",
            "trial_expires_at": None,
            "grace_expires_at": None,
            "reminder_visible": False,
            "payment_required": False,
        }

    state = "PAID" if current_time < expires_at else "EXPIRED"
    return {
        "access_state": state,
        "trial_expires_at": None,
        "grace_expires_at": expires_at,
        "reminder_visible": state == "EXPIRED",
        "payment_required": state == "EXPIRED",
    }


def restore_legacy_expired_trial_access(user: User, now: datetime | None = None) -> bool:
    if user.is_active or user.is_deleted:
        return False

    if (user.account_status or "").upper() != "SUSPENDED":
        return False

    current_time = now or _utc_now()
    if user.account_access_expires_at is None or user.account_access_expires_at > current_time:
        return False

    user.is_active = True
    user.account_status = "ACTIVE"
    user.account_access_expires_at = None
    return True


def queue_due_trial_reminders(db, now: datetime | None = None) -> int:
    return 0
