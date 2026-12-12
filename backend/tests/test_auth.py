from __future__ import annotations

import importlib
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app import fastapi_auth
from app.fastapi_auth import CurrentUser
from app.models.loan_application import LoanApplication
from app.models.roles import Role
from app.models.autosave_draft import AutosaveDraft
from app.models.subscription import Subscription, SubscriptionPlan
from app.models.users import AuthSession, User
from app.routes import apple_auth as apple_auth_routes
from app.routes import subscriptions as subscriptions_routes
from app.routes import security as security_routes


@pytest.mark.parametrize(
    ("username", "roles"),
    [
        ("multi-role-admin", [SimpleNamespace(name="admin")]),
    ],
)
def test_effective_token_role_promotes_admin_accounts(username, roles):
    user = SimpleNamespace(
        username=username,
        role="subscriber_borrower",
        roles=roles,
        role_ref=None,
    )

    assert security_routes._effective_token_role(user) == "admin"


def test_effective_token_role_does_not_promote_reserved_username():
    user = SimpleNamespace(
        username="admin123",
        role="subscriber_borrower",
        roles=[],
        role_ref=None,
    )

    assert security_routes._effective_token_role(user) == "subscriber_borrower"


def test_build_profile_completion_uses_current_autosave_draft():
    db = FakeSession()
    db.rows_by_model[AutosaveDraft] = [
        SimpleNamespace(payload={"completionPercent": 100}),
    ]

    assert security_routes._has_completed_build_profile(SimpleNamespace(id=7), db) is True


def test_build_profile_completion_falls_back_to_permanent_profile():
    db = FakeSession()
    db.rows_by_model[LoanApplication] = [
        SimpleNamespace(requirements={"buildProfile": {"completionPercent": 100}}),
    ]

    assert security_routes._has_completed_build_profile(SimpleNamespace(id=7), db) is True


def test_primary_use_choice_is_validated_and_recorded():
    user = SimpleNamespace(primary_use="ALL")
    payload = security_routes.LoginRequest(
        username="subscriber",
        password="password123",
        primary_use="WEALTH_MANAGEMENT",
    )

    security_routes._record_primary_use_choice(user, payload.primary_use)

    assert user.primary_use == "WEALTH_MANAGEMENT"


class FakeQuery:
    def __init__(self, rows: list[object]):
        self._rows = rows

    def filter(self, *_criteria):
        return self

    def first(self):
        return self._rows[0] if self._rows else None

    def all(self):
        return list(self._rows)

    def join(self, *_args, **_kwargs):
        return self

    def distinct(self):
        return self

    def order_by(self, *_args, **_kwargs):
        return self


class FakeSession:
    def __init__(self):
        self.rows_by_model: dict[type, list[object]] = {}

    def query(self, model):
        return FakeQuery(list(self.rows_by_model.get(model, [])))

    def add(self, row):
        bucket = self.rows_by_model.setdefault(type(row), [])
        if getattr(row, "id", None) is None:
            setattr(row, "id", len(bucket) + 1)
        bucket.append(row)

    def flush(self):
        return None

    def commit(self):
        return None

    def refresh(self, _row):
        return None

    def delete(self, row):
        self.rows_by_model.setdefault(type(row), []).remove(row)

    def close(self):
        return None


@pytest.fixture
def fake_db():
    session = FakeSession()
    session.rows_by_model[Role] = [
        Role(id=1, name="subscriber_borrower", description="Borrower role", is_system=True),
        Role(id=2, name="subscriber_lender", description="Lender role", is_system=True),
        Role(id=3, name="subscriber", description="Subscriber role", is_system=True),
    ]
    return session


@pytest.fixture
def app_client(monkeypatch, fake_db: FakeSession):
    monkeypatch.setenv("ENFORCE_AUTH", "true")
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-for-fastapi-auth")
    monkeypatch.setenv("ENABLE_RATE_LIMIT", "false")

    import security.auth as auth_module

    auth_module = importlib.reload(auth_module)
    security_module = importlib.reload(security_routes)

    app = FastAPI()
    app.include_router(security_module.router, prefix="/api")
    app.dependency_overrides[security_module.get_db] = lambda: fake_db
    app.dependency_overrides[fastapi_auth.get_db] = lambda: fake_db

    with TestClient(app) as client:
        yield client, auth_module, fake_db

    app.dependency_overrides.clear()


@pytest.fixture
def apple_auth_client(monkeypatch, fake_db: FakeSession):
    monkeypatch.setenv("ENFORCE_AUTH", "true")
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-for-fastapi-auth")
    monkeypatch.setenv("ENABLE_RATE_LIMIT", "false")

    import security.auth as auth_module

    auth_module = importlib.reload(auth_module)
    security_module = importlib.reload(security_routes)
    apple_auth_module = importlib.reload(apple_auth_routes)

    app = FastAPI()
    app.include_router(apple_auth_module.router)
    app.dependency_overrides[apple_auth_module.get_db] = lambda: fake_db

    with TestClient(app) as client:
        yield client, auth_module, fake_db, apple_auth_module

    app.dependency_overrides.clear()


@pytest.fixture
def subscriptions_client(monkeypatch, fake_db: FakeSession):
    monkeypatch.setenv("ENFORCE_AUTH", "true")
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-for-fastapi-auth")
    monkeypatch.setenv("ENABLE_RATE_LIMIT", "false")

    import security.auth as auth_module

    auth_module = importlib.reload(auth_module)
    subscriptions_module = importlib.reload(subscriptions_routes)

    app = FastAPI()
    app.include_router(subscriptions_module.router, prefix="/api")
    monkeypatch.setattr(subscriptions_module, "SessionLocal", lambda: fake_db)
    app.dependency_overrides[subscriptions_module.require_authenticated_user] = lambda: CurrentUser(
        id=11,
        username="subscriber",
        role="subscriber_borrower",
    )

    with TestClient(app) as client:
        yield client, auth_module, fake_db

    app.dependency_overrides.clear()


@pytest.mark.parametrize(
    ("subscriber_type", "expected_role"),
    [
        ("borrower", "subscriber_borrower"),
        ("lender", "subscriber_lender"),
    ],
)
def test_register_endpoint_assigns_normal_user_access(app_client, subscriber_type, expected_role):
    client, _auth_module, fake_db = app_client
    fake_db.rows_by_model[Role] = [
        Role(id=1, name=expected_role, description="Public registration role", is_system=True),
    ]

    response = client.post(
        "/api/auth/register",
        json={
            "username": f"test-{subscriber_type}",
            "email": f"{subscriber_type}@example.com",
            "password": "password123",
            "subscriber_type": subscriber_type,
            "lender_data_sharing_consent": False,
        },
    )

    assert response.status_code == 201
    assert response.json()["user"]["username"] == f"test-{subscriber_type}"
    assert response.json()["user"]["role"] == expected_role
    assert "admin" not in response.json()["user"]["roles"]
    assert response.json()["access_token"]
    assert response.json()["refresh_token"]
    assert response.json()["user"]["account_access_expires_at"] is None
    assert response.json()["user"]["access_state"] == "FREE"
    assert len(fake_db.rows_by_model[User]) == 1
    registered_user = fake_db.rows_by_model[User][0]
    assert registered_user.role == expected_role
    assert all(role.name != "admin" for role in registered_user.roles)
    assert registered_user.lender_data_sharing_consent is False
    assert registered_user.lender_data_sharing_consent_recorded_at is not None


def test_csp_report_endpoint_sanitizes_violation_urls(app_client, monkeypatch):
    client, _auth_module, _fake_db = app_client
    captured: list[tuple[str, dict[str, object]]] = []
    monkeypatch.setattr(
        security_routes.security_logger,
        "warning",
        lambda message, **fields: captured.append((message, fields)),
    )

    response = client.post(
        "/api/auth/csp-report",
        headers={"Content-Type": "application/csp-report"},
        content=json.dumps({
            "csp-report": {
                "document-uri": "https://app.example.com/private/account?token=secret",
                "effective-directive": "script-src-elem",
                "blocked-uri": "https://unexpected.example.net/tracker.js?user=42",
                "source-file": "https://app.example.com/assets/index.js?build=7",
                "script-sample": "sensitive inline content",
                "disposition": "report",
            },
        }),
    )

    assert response.status_code == 204
    assert captured == [(
        "csp_violation_report",
        {
            "effective_directive": "script-src-elem",
            "blocked_origin": "https://unexpected.example.net",
            "document_origin": "https://app.example.com",
            "source_origin": "https://app.example.com",
            "disposition": "report",
        },
    )]


def test_withdrawing_lender_data_sharing_consent_updates_choice_timestamp(app_client):
    client, auth_module, fake_db = app_client
    user = User(
        id=13,
        username="consent-user",
        email="consent@example.com",
        password_hash=auth_module.hash_password("password123"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        lender_data_sharing_consent=True,
        lender_data_sharing_consent_recorded_at=datetime.now(timezone.utc),
        mfa_enabled=False,
    )
    fake_db.rows_by_model[User] = [user]
    token = auth_module.create_token(13, "consent-user", "subscriber_borrower", expires_in_hours=1)

    response = client.patch(
        "/api/auth/preferences",
        json={"lender_data_sharing_consent": False},
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200, response.text
    assert user.lender_data_sharing_consent is False
    assert user.lender_data_sharing_consent_recorded_at is not None
    assert "lender_data_sharing_consent_purpose" not in response.json()["user"]
    assert "lender_data_sharing_consent_version" not in response.json()["user"]
    assert "lender_data_sharing_consent_withdrawn_at" not in response.json()["user"]


def test_register_requires_turnstile_when_configured(app_client, monkeypatch):
    client, _auth_module, fake_db = app_client
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "turnstile-test-secret")
    monkeypatch.setenv("TURNSTILE_REQUIRED", "true")

    response = client.post(
        "/api/auth/register",
        json={
            "username": "blocked-user",
            "email": "blocked@example.com",
            "password": "password123",
            "subscriber_type": "borrower",
            "lender_data_sharing_consent": False,
        },
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "Complete the security verification before continuing"
    assert fake_db.rows_by_model.get(User, []) == []


def test_password_reset_verifies_turnstile_before_sending_email(app_client, monkeypatch):
    client, auth_module, fake_db = app_client
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "turnstile-test-secret")
    monkeypatch.setenv("TURNSTILE_REQUIRED", "true")
    monkeypatch.setenv("SMTP_SERVER", "smtp.example.com")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("SMTP_USERNAME", "mailer@example.com")
    monkeypatch.setenv("SMTP_PASSWORD", "smtp-password")
    user = User(
        id=7,
        username="reset-user",
        email="reset@example.com",
        password_hash=auth_module.hash_password("password123"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        mfa_enabled=False,
    )
    fake_db.rows_by_model[User] = [user]
    events = []

    class TurnstileResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {"success": True}

    def verify_turnstile(url, *, data, timeout):
        events.append("turnstile")
        assert url == security_routes.TURNSTILE_VERIFY_URL
        assert data["response"] == "verified-token"
        assert timeout == 5
        return TurnstileResponse()

    def send_reset_email(*_args, **_kwargs):
        events.append("email")

    monkeypatch.setattr(security_routes.requests, "post", verify_turnstile)
    monkeypatch.setattr(security_routes, "send_email", send_reset_email)

    response = client.post(
        "/api/auth/password-reset-request",
        json={
            "email_or_username": "reset@example.com",
            "turnstile_token": "verified-token",
        },
    )

    assert response.status_code == 200
    assert events == ["turnstile", "email"]


def test_login_endpoint_exists(app_client):
    client, auth_module, fake_db = app_client

    user = User(
        id=1,
        username="loginuser",
        email="login@example.com",
        password_hash=auth_module.hash_password("password123"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        mfa_enabled=False,
    )
    fake_db.rows_by_model[User] = [user]

    response = client.post(
        "/api/auth/login",
        json={"username": "loginuser", "password": "password123"},
    )

    assert response.status_code == 200
    payload = response.json()
    assert "access_token" in payload
    assert "refresh_token" in payload


def test_login_reports_missing_account_after_verification(app_client):
    client, _auth_module, _fake_db = app_client

    response = client.post(
        "/api/auth/login",
        json={"username": "missing@example.com", "password": "password123"},
    )

    assert response.status_code == 404
    assert response.json()["detail"] == "Account not found. Continue to registration."


def test_login_keeps_wrong_password_as_invalid_credentials(app_client):
    client, auth_module, fake_db = app_client
    user = User(
        id=12,
        username="existinguser",
        email="existing@example.com",
        password_hash=auth_module.hash_password("correct-password"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        mfa_enabled=False,
    )
    fake_db.rows_by_model[User] = [user]

    response = client.post(
        "/api/auth/login",
        json={"username": "existing@example.com", "password": "wrong-password"},
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid credentials"


@pytest.mark.parametrize(
    ("is_active", "account_status"),
    [
        (False, "ACTIVE"),
        (True, "DISABLED"),
    ],
)
def test_login_provides_reactivation_notice_for_disabled_account(
    app_client,
    is_active,
    account_status,
):
    client, auth_module, fake_db = app_client
    user = User(
        id=13,
        username="disableduser",
        email="disabled@example.com",
        password_hash=auth_module.hash_password("correct-password"),
        role="subscriber_borrower",
        is_active=is_active,
        is_deleted=False,
        account_status=account_status,
        mfa_enabled=False,
    )
    fake_db.rows_by_model[User] = [user]

    response = client.post(
        "/api/auth/login",
        json={"username": "disabled@example.com", "password": "correct-password"},
    )

    assert response.status_code == 403
    assert response.json()["detail"] == (
        "Please contact your administrator or support to request reactivation or "
        "Signin with another account or Create a New Account"
    )


def test_login_does_not_call_turnstile(app_client, monkeypatch):
    client, auth_module, fake_db = app_client
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "turnstile-test-secret")
    monkeypatch.setenv("TURNSTILE_REQUIRED", "true")
    user = User(
        id=2,
        username="captchauser",
        email="captcha@example.com",
        password_hash=auth_module.hash_password("password123"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        mfa_enabled=False,
    )
    fake_db.rows_by_model[User] = [user]

    turnstile_request = pytest.fail
    monkeypatch.setattr(security_routes.requests, "post", turnstile_request)
    response = client.post(
        "/api/auth/login",
        json={
            "username": "captchauser",
            "password": "password123",
        },
    )

    assert response.status_code == 200


def test_login_treats_legacy_expired_trial_account_as_free(app_client):
    client, auth_module, fake_db = app_client

    user = User(
        id=11,
        username="expireduser",
        email="expired@example.com",
        password_hash=auth_module.hash_password("password123"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        mfa_enabled=False,
        account_access_expires_at=datetime.now(timezone.utc) - timedelta(days=1),
    )
    fake_db.rows_by_model[User] = [user]

    response = client.post(
        "/api/auth/login",
        json={"username": "expireduser", "password": "password123"},
    )

    assert response.status_code == 200
    assert response.json()["access_token"]
    assert response.json()["refresh_token"]
    assert response.json()["user"]["is_active"] is True
    assert response.json()["user"]["access_state"] == "FREE"
    assert response.json()["user"]["payment_required"] is False
    assert user.is_active is True
    assert user.account_status == "ACTIVE"
    assert len(fake_db.rows_by_model[AuthSession]) == 1


def test_apple_callback_route_exchanges_code_and_redirects_to_android(app_client, monkeypatch):
    client, _auth_module, _fake_db = app_client

    class AppleTokenResponse:
        ok = True

        @staticmethod
        def json():
            return {
                "id_token": "apple-identity-token",
                "access_token": "apple-access-token",
                "refresh_token": "apple-refresh-token",
            }

    monkeypatch.setattr(security_routes, "_create_apple_client_secret", lambda: "client-secret")
    monkeypatch.setattr(security_routes.requests, "post", lambda *args, **kwargs: AppleTokenResponse())
    monkeypatch.setattr(security_routes, "_verify_apple_id_token", lambda token: {"sub": "apple-user"})

    response = client.post(
        "/api/auth/apple/callback",
        data={
            "code": "apple-authorization-code",
            "id_token": "apple-identity-token",
            "state": "apple-state",
        },
        follow_redirects=False,
    )

    assert response.status_code == 303
    assert response.headers["location"] == (
        "filscore://apple-callback?success=true"
        "&id_token=apple-identity-token"
        "&access_token=apple-access-token"
        "&refresh_token=apple-refresh-token"
    )


def test_apple_callback_route_has_a_readiness_page(app_client):
    client, _auth_module, _fake_db = app_client

    response = client.get("/api/auth/apple/callback")

    assert response.status_code == 200
    assert "callback is ready" in response.text


def test_create_free_subscription_allows_authenticated_subscriber(subscriptions_client):
    client, _auth_module, fake_db = subscriptions_client

    fake_db.rows_by_model[SubscriptionPlan] = [
        SubscriptionPlan(
            id=1,
            plan_code="FREE",
            plan_name="Free",
            billing_cycle="MONTHLY",
            is_active=True,
            is_public=True,
        )
    ]
    fake_db.rows_by_model[Subscription] = []

    response = client.post(
        "/api/subscriptions/create-free",
        json={"user_id": 11},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["user_id"] == 11
    assert payload["subscription_type"] == "FREE"


def test_apple_callback_route_rejects_non_form_payloads(app_client):
    client, _auth_module, _fake_db = app_client

    response = client.post(
        "/api/auth/apple/callback",
        json={"id_token": "not-form-encoded"},
    )

    assert response.status_code == 415


def test_apple_id_token_verifier_accepts_a_valid_rs256_token(monkeypatch):
    from cryptography.hazmat.primitives.asymmetric import rsa

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    key_id = "apple-test-key"
    public_jwk = security_routes.jwt.algorithms.RSAAlgorithm.to_jwk(
        private_key.public_key(),
        as_dict=True,
    )
    public_jwk["kid"] = key_id
    now = datetime.now(timezone.utc)
    identity_token = security_routes.jwt.encode(
        {
            "iss": security_routes.APPLE_OAUTH_ISSUER,
            "aud": "com.quantech.filscore.web",
            "sub": "apple-user-123",
            "email": "apple-user@example.com",
            "email_verified": True,
            "iat": now,
            "exp": now + timedelta(minutes=5),
        },
        private_key,
        algorithm="RS256",
        headers={"kid": key_id},
    )

    monkeypatch.setattr(
        security_routes,
        "_load_apple_sign_in_keys",
        lambda: [public_jwk],
    )
    monkeypatch.setattr(
        security_routes,
        "APPLE_OAUTH_CLIENT_ID",
        "com.quantech.filscore.web",
    )

    decoded = security_routes._verify_apple_id_token(identity_token)

    assert decoded["sub"] == "apple-user-123"
    assert decoded["email"] == "apple-user@example.com"


def test_apple_id_token_verifier_reports_service_id_mismatch(monkeypatch):
    from cryptography.hazmat.primitives.asymmetric import rsa

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    key_id = "apple-test-key"
    public_jwk = security_routes.jwt.algorithms.RSAAlgorithm.to_jwk(
        private_key.public_key(),
        as_dict=True,
    )
    public_jwk["kid"] = key_id
    now = datetime.now(timezone.utc)
    identity_token = security_routes.jwt.encode(
        {
            "iss": security_routes.APPLE_OAUTH_ISSUER,
            "aud": "different.apple.service-id",
            "sub": "apple-user-123",
            "iat": now,
            "exp": now + timedelta(minutes=5),
        },
        private_key,
        algorithm="RS256",
        headers={"kid": key_id},
    )

    monkeypatch.setattr(
        security_routes,
        "_load_apple_sign_in_keys",
        lambda: [public_jwk],
    )
    monkeypatch.setattr(
        security_routes,
        "APPLE_OAUTH_CLIENT_ID",
        "com.quantech.filscore.web",
    )

    with pytest.raises(HTTPException) as error:
        security_routes._verify_apple_id_token(identity_token)

    assert error.value.status_code == 401
    assert "unsupported client ID" in error.value.detail


def test_apple_id_token_verifier_accepts_native_ios_audience(monkeypatch):
    from cryptography.hazmat.primitives.asymmetric import rsa

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    key_id = "apple-native-test-key"
    public_jwk = security_routes.jwt.algorithms.RSAAlgorithm.to_jwk(
        private_key.public_key(),
        as_dict=True,
    )
    public_jwk["kid"] = key_id
    now = datetime.now(timezone.utc)
    identity_token = security_routes.jwt.encode(
        {
            "iss": security_routes.APPLE_OAUTH_ISSUER,
            "aud": "com.quantech.filscore",
            "sub": "native-apple-user-123",
            "iat": now,
            "exp": now + timedelta(minutes=5),
        },
        private_key,
        algorithm="RS256",
        headers={"kid": key_id},
    )

    monkeypatch.setattr(security_routes, "_load_apple_sign_in_keys", lambda: [public_jwk])
    monkeypatch.setattr(security_routes, "APPLE_IOS_CLIENT_ID", "com.quantech.filscore")

    claims = security_routes._verify_apple_id_token(identity_token)

    assert claims["sub"] == "native-apple-user-123"


def test_delete_account_endpoint_disables_authenticated_user(app_client):
    client, auth_module, fake_db = app_client

    user = User(
        id=7,
        username="deleteuser",
        email="delete@example.com",
        password_hash=auth_module.hash_password("password123"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        mfa_enabled=False,
    )
    fake_db.rows_by_model[User] = [user]

    token = auth_module.create_token(7, "deleteuser", "subscriber_borrower", expires_in_hours=1)

    response = client.post(
        "/api/auth/delete-account",
        json={"current_password": "password123"},
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200, response.text
    assert "disabled" in response.json()["message"].lower()
    assert user.is_active is False
    assert user.is_deleted is True


def test_delete_account_endpoint_allows_apple_account_without_reauthentication(app_client):
    client, auth_module, fake_db = app_client

    user = User(
        id=9,
        username="appledeleteuser",
        email="apple-delete@example.com",
        apple_subject="apple-sub-delete-123",
        password_hash=auth_module.hash_password("unknown-generated-password"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        mfa_enabled=False,
    )
    fake_db.rows_by_model[User] = [user]
    token = auth_module.create_token(9, "appledeleteuser", "subscriber_borrower", expires_in_hours=1)

    response = client.post(
        "/api/auth/delete-account",
        json={},
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200, response.text
    assert user.is_active is False
    assert user.is_deleted is True


def test_delete_account_endpoint_allows_google_account_without_reauthentication(app_client):
    client, auth_module, fake_db = app_client

    user = User(
        id=10,
        username="googledeleteuser",
        email="google-delete@example.com",
        password_hash=auth_module.hash_password("unknown-generated-password"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        mfa_enabled=False,
    )
    fake_db.rows_by_model[User] = [user]
    token = auth_module.create_token(
        10,
        "googledeleteuser",
        "subscriber_borrower",
        expires_in_hours=1,
        auth_provider="google",
    )

    response = client.post(
        "/api/auth/delete-account",
        json={},
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200, response.text
    assert user.is_active is False
    assert user.is_deleted is True


def test_logout_revokes_refresh_session_without_access_token(app_client):
    client, _auth_module, fake_db = app_client
    refresh_token = "refresh-token-for-logout"
    session = AuthSession(
        id=1,
        user_id=14,
        refresh_token_hash=security_routes.hashlib.sha256(
            refresh_token.encode("utf-8")
        ).hexdigest(),
        jti="logout-refresh-jti",
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
    )
    fake_db.rows_by_model[AuthSession] = [session]

    response = client.post(
        "/api/auth/logout",
        json={"refresh_token": refresh_token},
    )

    assert response.status_code == 200, response.text
    assert response.json() == {"message": "Logged out"}
    assert session.revoked_at is not None


def test_disconnect_google_revokes_provider_session_and_access_token(app_client):
    client, auth_module, fake_db = app_client
    user = User(
        id=14,
        username="google-disconnect-user",
        email="google-disconnect@example.com",
        password_hash=auth_module.hash_password("unknown-generated-password"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        mfa_enabled=False,
    )
    session = AuthSession(
        id=1,
        user_id=14,
        refresh_token_hash="google-refresh-hash",
        jti="google-refresh-jti",
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
    )
    fake_db.rows_by_model[User] = [user]
    fake_db.rows_by_model[AuthSession] = [session]
    token = auth_module.create_token(
        14,
        "google-disconnect-user",
        "subscriber_borrower",
        expires_in_hours=1,
        auth_provider="google",
        session_jti="google-refresh-jti",
    )
    headers = {"Authorization": f"Bearer {token}"}

    response = client.delete("/api/auth/providers/google", headers=headers)

    assert response.status_code == 200, response.text
    assert response.json()["sign_out_required"] is True
    assert session.revoked_at is not None
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_disconnect_apple_removes_local_sign_in_link(app_client):
    client, auth_module, fake_db = app_client
    user = User(
        id=15,
        username="apple-disconnect-user",
        email="apple-disconnect@example.com",
        apple_subject="apple-subject-to-disconnect",
        password_hash=auth_module.hash_password("unknown-generated-password"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        mfa_enabled=False,
    )
    fake_db.rows_by_model[User] = [user]
    token = auth_module.create_token(
        15,
        "apple-disconnect-user",
        "subscriber_borrower",
        expires_in_hours=1,
        auth_provider="apple",
    )

    response = client.delete(
        "/api/auth/providers/apple",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200, response.text
    assert user.apple_subject is None


def test_disconnect_rejects_provider_other_than_current_session(app_client):
    client, auth_module, fake_db = app_client
    user = User(
        id=16,
        username="provider-mismatch-user",
        email="provider-mismatch@example.com",
        apple_subject="linked-apple-subject",
        password_hash=auth_module.hash_password("unknown-generated-password"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        mfa_enabled=False,
    )
    fake_db.rows_by_model[User] = [user]
    token = auth_module.create_token(
        16,
        "provider-mismatch-user",
        "subscriber_borrower",
        expires_in_hours=1,
        auth_provider="google",
    )

    response = client.delete(
        "/api/auth/providers/apple",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 409
    assert response.json()["detail"] == "This session is not signed in with Apple"
    assert user.apple_subject == "linked-apple-subject"


def test_delete_account_endpoint_requires_password_for_password_account(app_client):
    client, auth_module, fake_db = app_client

    user = User(
        id=11,
        username="passworddeleteuser",
        email="password-delete@example.com",
        password_hash=auth_module.hash_password("password123"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        mfa_enabled=False,
    )
    fake_db.rows_by_model[User] = [user]
    token = auth_module.create_token(11, "passworddeleteuser", "subscriber_borrower", expires_in_hours=1)

    response = client.post(
        "/api/auth/delete-account",
        json={},
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 401
    assert user.is_active is True
    assert user.is_deleted is False


def test_google_token_login_creates_google_authenticated_session(app_client, monkeypatch):
    client, auth_module, fake_db = app_client

    class FakeGoogleRequests:
        class Request:
            pass

    class FakeGoogleIdToken:
        @staticmethod
        def verify_oauth2_token(_token, _request, _audience):
            return {
                "email": "new-google-user@example.com",
                "email_verified": True,
            }

    monkeypatch.setattr(security_routes, "GOOGLE_OAUTH_CLIENT_ID", "google-web-client-id")
    monkeypatch.setattr(
        security_routes,
        "_load_google_auth_dependencies",
        lambda: (FakeGoogleRequests, FakeGoogleIdToken),
    )

    response = client.post(
        "/api/auth/google-token",
        json={
            "id_token": "verified-google-id-token",
            "subscriber_type": "borrower",
            "lender_data_sharing_consent": False,
        },
    )

    assert response.status_code == 200, response.text
    users = fake_db.rows_by_model.get(User, [])
    assert len(users) == 1
    assert response.json()["user"]["has_google_sign_in"] is True
    token_payload = auth_module.decode_token(response.json()["access_token"])
    assert token_payload.auth_provider == "google"

    refresh_response = client.post(
        "/api/auth/refresh",
        json={"refresh_token": response.json()["refresh_token"]},
    )

    assert refresh_response.status_code == 200, refresh_response.text
    refreshed_access_token = refresh_response.json()["access_token"]
    assert auth_module.decode_token(refreshed_access_token).auth_provider == "google"

    me_response = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {refreshed_access_token}"},
    )

    assert me_response.status_code == 200, me_response.text
    assert me_response.json()["user"]["has_google_sign_in"] is True


def test_google_email_lookup_is_case_insensitive():
    captured = SimpleNamespace(criterion=None)

    class CapturingQuery:
        def filter(self, criterion):
            captured.criterion = criterion
            return self

        def first(self):
            return None

    class CapturingSession:
        def query(self, model):
            assert model is User
            return CapturingQuery()

    assert security_routes._find_user_by_email(
        CapturingSession(),
        " Existing.User@Example.COM ",
    ) is None
    compiled = str(
        captured.criterion.compile(compile_kwargs={"literal_binds": True})
    ).lower()
    assert "lower(users.email)" in compiled
    assert "existing.user@example.com" in compiled


def test_delete_account_endpoint_removes_data_but_retains_account(app_client):
    client, auth_module, fake_db = app_client

    user = User(
        id=8,
        username="retainuser",
        email="retain@example.com",
        password_hash=auth_module.hash_password("password123"),
        role="subscriber_borrower",
        is_active=True,
        is_deleted=False,
        account_status="ACTIVE",
        first_name="Retain",
        mobile_no="09171234567",
        profile_photo="profile-data",
        lender_data_sharing_consent=True,
        mfa_enabled=False,
    )
    draft = AutosaveDraft(
        id=1,
        owner_id=user.id,
        scope="profile",
        entity_key="current",
        payload={"income": 1000},
        revision=1,
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
    )
    fake_db.rows_by_model[User] = [user]
    fake_db.rows_by_model[AutosaveDraft] = [draft]

    token = auth_module.create_token(8, "retainuser", "subscriber_borrower", expires_in_hours=1)
    response = client.post(
        "/api/auth/delete-account",
        json={"current_password": "password123", "deletion_mode": "data_only"},
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200, response.text
    assert "data deleted" in response.json()["message"].lower()
    assert user.is_active is True
    assert user.is_deleted is False
    assert user.account_status == "ACTIVE"
    assert user.first_name is None
    assert user.mobile_no is None
    assert user.profile_photo is None
    assert fake_db.rows_by_model[AutosaveDraft] == []


def test_apple_token_endpoint_creates_user_on_first_sign_in(apple_auth_client, monkeypatch):
    client, _auth_module, fake_db, apple_auth_module = apple_auth_client
    queued_user_ids: list[int] = []

    monkeypatch.setattr(
        apple_auth_module,
        "_verify_apple_id_token",
        lambda _token: {
            "email": "new-apple-user@example.com",
            "sub": "apple-sub-123",
            "email_verified": True,
        },
    )
    monkeypatch.setattr(
        security_routes,
        "_build_login_payload",
        lambda user, _request, _db, auth_provider=None: {
            "access_token": "test-access-token",
            "refresh_token": "test-refresh-token",
            "token_type": "bearer",
            "user": {"id": user.id, "email": user.email, "role": user.role},
        },
    )
    monkeypatch.setattr(
        security_routes,
        "queue_admin_notification_for_new_user",
        lambda user, _db: queued_user_ids.append(user.id),
    )

    response = client.post(
        "/auth/apple-token",
        json={
            "identity_token": "apple-token-value",
            "subscriber_type": "borrower",
            "lender_data_sharing_consent": False,
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["access_token"] == "test-access-token"
    assert payload["user"]["email"] == "new-apple-user@example.com"

    users = fake_db.rows_by_model.get(User, [])
    assert len(users) == 1
    assert users[0].email == "new-apple-user@example.com"
    assert users[0].apple_subject == "apple-sub-123"
    assert users[0].role == "subscriber_borrower"
    assert queued_user_ids == [users[0].id]

    monkeypatch.setattr(
        apple_auth_module,
        "_verify_apple_id_token",
        lambda _token: {"sub": "apple-sub-123"},
    )
    repeat_response = client.post(
        "/auth/apple-token",
        json={"identity_token": "repeat-apple-token-value"},
    )

    assert repeat_response.status_code == 200
    assert repeat_response.json()["user"]["email"] == "new-apple-user@example.com"
    assert len(fake_db.rows_by_model.get(User, [])) == 1
    assert queued_user_ids == [users[0].id]


def test_apple_token_endpoint_requires_identity_token(apple_auth_client):
    client, _auth_module, _fake_db, _apple_auth_module = apple_auth_client

    response = client.post(
        "/auth/apple-token",
        json={
            "id_token": "wrong-field",
            "subscriber_type": "borrower",
            "lender_data_sharing_consent": False,
        },
    )

    assert response.status_code == 422
