"""Convert trial-based free accounts to permanent free access."""

from sqlalchemy import text

from app.database import engine


MIGRATION_STATEMENTS = [
    """
    UPDATE subscriptions
    SET status = 'ACTIVE',
        trial_start = NULL,
        trial_end = NULL,
        auto_renew = FALSE
    WHERE subscription_type = 'FREE'
      AND status IN ('PENDING', 'TRIAL', 'ACTIVE')
    """,
    """
    UPDATE users AS account
    SET account_access_expires_at = NULL
    WHERE NOT EXISTS (
      SELECT 1
      FROM subscriptions AS subscription
      WHERE subscription.user_id = account.id
        AND subscription.status = 'ACTIVE'
        AND subscription.subscription_type IN ('PAID', 'LIFETIME')
        AND subscription.is_deleted = FALSE
    )
    """,
]


def run_migration() -> None:
    with engine.begin() as connection:
        for statement in MIGRATION_STATEMENTS:
            connection.execute(text(statement))


if __name__ == "__main__":
    run_migration()
    print("Permanent free-account migration completed.")