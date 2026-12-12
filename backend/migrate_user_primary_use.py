"""Add the persisted primary-use preference used for post-login routing."""

from sqlalchemy import text

from app.database import engine


ALTER_STATEMENTS = [
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS primary_use VARCHAR(30) NOT NULL DEFAULT 'ALL'",
    """
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_primary_use'
      ) THEN
        ALTER TABLE users
        ADD CONSTRAINT chk_users_primary_use
        CHECK (primary_use IN ('LOAN','WEALTH_MANAGEMENT','INSURANCE','BUDGET','ALL'));
      END IF;
    END $$
    """,
]


def run_migration() -> None:
    with engine.begin() as connection:
        for statement in ALTER_STATEMENTS:
            connection.execute(text(statement))


if __name__ == "__main__":
    run_migration()
    print("User primary-use migration completed.")