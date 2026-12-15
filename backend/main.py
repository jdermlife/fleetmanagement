import os
import json
import asyncio
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from starlette.middleware.gzip import GZipMiddleware
from sqlalchemy import text

from app.api_path_compat import ApiPathCompatibilityMiddleware
from app.cors import get_allowed_frontend_origins, get_configured_frontend_origins, get_frontend_origin_regex
from app.database import Base, SessionLocal, engine
from app.fastapi_rate_limit import RATE_LIMIT_ENABLED, RateLimitMiddleware
from app.models.loan_application import LoanApplication  # noqa: F401
from app.models.audit_log import AuditLog  # noqa: F401
from app.models.autosave_draft import AutosaveDraft  # noqa: F401
from app.models.profile_history import HistoryConfiguration, ProfileHistory  # noqa: F401
from app.models.ai_governance import AIRequest, AIResponse, AIFeedback  # noqa: F401
from app.models.vehicles import Vehicle  # noqa: F401
from app.models.fuel_logs import FuelLog  # noqa: F401
from app.models.maintenance_logs import MaintenanceRecord  # noqa: F401
from app.models.insurance_records import InsuranceRecord  # noqa: F401
from app.models.gps_tracking import GpsTrackingRecord  # noqa: F401
from app.models.document import Document, DocumentVersion, DocumentTag, DocumentSignature  # noqa: F401
from app.models.notification import (
    Notification,
    NotificationDeadLetter,
    NotificationDeliveryAttempt,
    NotificationPreference,
    NotificationTemplate,
)  # noqa: F401
from app.models.users import User, AuthSession, MfaBackupCode  # noqa: F401
from app.models.roles import Role, Permission  # noqa: F401
from app.models.subscription import (  # noqa: F401
    Feature,
    PaymentProvider,
    PaymentWebhook,
    PlanFeature,
    Subscription,
    SubscriptionEvent,
    SubscriptionInvoice,
    SubscriptionPayment,
    SubscriptionPlan,
    SubscriptionUsage,
    StoreProduct,
    StorePurchase,
)
from app.routes.drivers import router as driver_router
from app.routes.dashboard import router as dashboard_router
from app.routes.ai import router as ai_router
from app.routes.page_assistant import router as page_assistant_router
from app.routes.workflow import router as workflow_router
from app.routes.documents import router as documents_router
from app.routes.audit_logs import router as audit_logs_router
from app.routes.notifications import router as notifications_router
from app.routes.security import router as security_router, admin_router as security_admin_router
from app.routes.apple_auth import router as apple_auth_router
from app.routes.fleet_operations import router as fleet_operations_router
from app.routes.autosave_drafts import router as autosave_drafts_router
from app.routes.profile_history import router as profile_history_router
from app.routes.profile_monthly_snapshots import router as profile_monthly_snapshots_router
from app.routes.life_protect import router as life_protect_router
from app.routes.profile_search import router as profile_search_router
from app.observability import setup_observability
from app.services.audit_log_service import create_immutable_audit_constraints, write_audit_log
from app.services.autosave_audit import (
    autosave_request_audit_metadata,
    autosave_response_audit_metadata,
    is_autosave_draft_path,
)
from app.services.profile_history_audit import (
    is_profile_history_path,
    profile_history_request_audit_metadata,
    profile_history_response_audit_metadata,
)
from app.services.account_access_service import queue_due_trial_reminders
from app.services.bill_reminder_service import queue_due_bill_reminders
from app.services.notification_service import dispatch_queued_notifications
from app.services.security_bootstrap import seed_roles_and_permissions
from security.auth import TokenError, decode_token
from logging_config import request_logger, backend_logger, error_logger

from app.routes.lease import router as lease_router
from app.routes.database import router as database_router
from app.routes.loan_routes import router as loan_router
from app.routes.paymongo import router as paymongo_router
from app.routes.paypal import router as paypal_router
from app.routes.subscriptions import router as subscriptions_router
from migrate_loan_application_owner import add_loan_application_owner_column
from migrate_bill_reminder_email import run_migration as migrate_bill_reminder_email
from migrate_overall_scores_composite_fields import ensure_composite_score_columns
from migrate_overall_scores_wealth_fields import ensure_wealth_score_columns
from migrate_profile_history import run_migration as migrate_profile_history

environment = os.getenv("ENVIRONMENT", "development").lower()
is_production = environment == "production"
api_docs_enabled = os.getenv("ENABLE_API_DOCS", "false" if is_production else "true").lower() == "true"

auto_run_schema_migrations = os.getenv("AUTO_RUN_SCHEMA_MIGRATIONS", "false").lower() == "true"
notification_dispatcher_enabled = os.getenv("NOTIFICATION_DISPATCHER_ENABLED", "true").lower() == "true"
notification_dispatch_interval_seconds = int(os.getenv("NOTIFICATION_DISPATCH_INTERVAL_SECONDS", "30"))
notification_dispatch_batch_size = int(os.getenv("NOTIFICATION_DISPATCH_BATCH_SIZE", "100"))
notification_dispatcher_task: asyncio.Task | None = None
history_retention_enabled = os.getenv("HISTORY_RETENTION_ENABLED", "true").lower() == "true"
history_retention_interval_seconds = int(os.getenv("HISTORY_RETENTION_INTERVAL_SECONDS", "86400"))
history_retention_task: asyncio.Task | None = None
monthly_snapshot_scheduler_enabled = os.getenv("MONTHLY_SNAPSHOT_SCHEDULER_ENABLED", "true").lower() == "true"
monthly_snapshot_scheduler_interval_seconds = int(
    os.getenv("MONTHLY_SNAPSHOT_SCHEDULER_INTERVAL_SECONDS", "86400")
)
monthly_snapshot_scheduler_task: asyncio.Task | None = None


async def _notification_dispatcher_loop() -> None:
    while True:
        db = SessionLocal()
        try:
            queue_due_trial_reminders(db)
            queue_due_bill_reminders(db)
            dispatch_queued_notifications(db, limit=notification_dispatch_batch_size)
        except Exception as exc:
            backend_logger.error("Notification dispatcher loop failed", error=str(exc))
        finally:
            db.close()

        await asyncio.sleep(notification_dispatch_interval_seconds)


async def _history_retention_loop() -> None:
    from app.services.profile_history_service import cleanup_expired_profile_history

    while True:
        db = SessionLocal()
        try:
            cleanup_expired_profile_history(db)
        except Exception as exc:
            db.rollback()
            backend_logger.error("Profile history retention cleanup failed", error=str(exc))
        finally:
            db.close()

        await asyncio.sleep(history_retention_interval_seconds)


async def _monthly_snapshot_scheduler_loop() -> None:
    from app.jobs.monthly_profile_snapshot import run_monthly_profile_snapshots

    while True:
        try:
            generated = await asyncio.to_thread(run_monthly_profile_snapshots)
            backend_logger.info(
                "Monthly profile snapshot scheduler completed",
                generated=generated,
            )
        except Exception as exc:
            backend_logger.error("Monthly profile snapshot scheduler failed", error=str(exc))

        await asyncio.sleep(monthly_snapshot_scheduler_interval_seconds)


def _ensure_loan_application_schema() -> None:
    if not auto_run_schema_migrations:
        return

    Base.metadata.create_all(bind=engine)
    add_loan_application_owner_column()

    with engine.begin() as connection:
        connection.execute(
            text(
                """
                ALTER TABLE loan_applications
                ADD COLUMN IF NOT EXISTS product_type VARCHAR;
                """
            )
        )
        connection.execute(
            text(
                """
                ALTER TABLE loan_applications
                ADD COLUMN IF NOT EXISTS requirements JSONB;
                """
            )
        )
        connection.execute(
            text(
                """
                ALTER TABLE loan_applications
                ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
                """
            )
        )
        connection.execute(
            text(
                """
                UPDATE loan_applications
                SET created_at = NOW()
                WHERE created_at IS NULL;
                """
            )
        )

        from app.workflow import create_workflow_tables

        create_workflow_tables(connection)
        create_immutable_audit_constraints(connection)
        connection.execute(
            text(
                """
                ALTER TABLE notifications
                ADD COLUMN IF NOT EXISTS attempts_count INTEGER DEFAULT 0;
                """
            )
        )
        connection.execute(
            text(
                """
                ALTER TABLE notifications
                ADD COLUMN IF NOT EXISTS max_attempts INTEGER DEFAULT 5;
                """
            )
        )
        connection.execute(
            text(
                """
                ALTER TABLE notifications
                ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ DEFAULT NOW();
                """
            )
        )
        connection.execute(
            text(
                """
                ALTER TABLE notifications
                ADD COLUMN IF NOT EXISTS dead_lettered_at TIMESTAMPTZ;
                """
            )
        )
        connection.execute(
            text(
                """
                ALTER TABLE notifications
                ADD COLUMN IF NOT EXISTS dead_letter_reason TEXT;
                """
            )
        )

    session = SessionLocal()
    try:
        seed_roles_and_permissions(session)
    except Exception:
        session.rollback()
    finally:
        session.close()


def _ensure_workflow_history_table() -> None:
    from app.workflow import create_workflow_tables

    with engine.begin() as connection:
        create_workflow_tables(connection)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global history_retention_task, monthly_snapshot_scheduler_task, notification_dispatcher_task

    ensure_composite_score_columns()
    ensure_wealth_score_columns()
    _ensure_loan_application_schema()
    _ensure_workflow_history_table()
    migrate_profile_history()
    migrate_bill_reminder_email()

    if notification_dispatcher_enabled and notification_dispatcher_task is None:
        notification_dispatcher_task = asyncio.create_task(_notification_dispatcher_loop())
    if history_retention_enabled and history_retention_task is None:
        history_retention_task = asyncio.create_task(_history_retention_loop())
    if monthly_snapshot_scheduler_enabled and monthly_snapshot_scheduler_task is None:
        monthly_snapshot_scheduler_task = asyncio.create_task(_monthly_snapshot_scheduler_loop())

    try:
        yield
    finally:
        if monthly_snapshot_scheduler_task:
            monthly_snapshot_scheduler_task.cancel()
            try:
                await monthly_snapshot_scheduler_task
            except asyncio.CancelledError:
                pass
            monthly_snapshot_scheduler_task = None
        if history_retention_task:
            history_retention_task.cancel()
            try:
                await history_retention_task
            except asyncio.CancelledError:
                pass
            history_retention_task = None
        if notification_dispatcher_task:
            notification_dispatcher_task.cancel()
            try:
                await notification_dispatcher_task
            except asyncio.CancelledError:
                pass
            notification_dispatcher_task = None

app = FastAPI(
    docs_url="/docs" if api_docs_enabled else None,
    redoc_url="/redoc" if api_docs_enabled else None,
    openapi_url="/openapi.json" if api_docs_enabled else None,
    lifespan=lifespan,
)
setup_observability(app)


@app.get("/.well-known/apple-app-site-association", include_in_schema=False)
def apple_app_site_association():
    payload = {
        "applinks": {
            "details": [
                {
                    "appIDs": ["34C869Z3H4.com.quantech.filscore"],
                    "components": [
                        {"/": "/*", "comment": "Open FILSCORE routes in the iOS app"},
                    ],
                }
            ]
        },
        "webcredentials": {
            "apps": ["34C869Z3H4.com.quantech.filscore"],
        },
    }
    return Response(
        content=json.dumps(payload, separators=(",", ":")),
        media_type="application/json",
        headers={"Cache-Control": "public, max-age=3600"},
    )

configured_origins = get_configured_frontend_origins()
origin_regex = get_frontend_origin_regex()

if is_production:
    if os.getenv("ENFORCE_AUTH", "true").lower() != "true":
        raise RuntimeError("ENFORCE_AUTH must be true in production")
    if not (os.getenv("SECRET_KEY") or os.getenv("JWT_SECRET")):
        raise RuntimeError("SECRET_KEY or JWT_SECRET must be configured in production")
    if not configured_origins:
        raise RuntimeError("FRONTEND_ORIGINS must be configured in production")
    if os.getenv("RATE_LIMIT_BACKEND", "memory").lower() != "redis":
        backend_logger.warning(
            "RATE_LIMIT_BACKEND is not redis in production; using in-memory rate limiting fallback",
        )

origins = get_allowed_frontend_origins(configured_origins)

cors_kwargs = {
    "allow_origins": origins,
    "allow_credentials": True,
    "allow_methods": ["*"],
    "allow_headers": ["*"],
}
if origin_regex:
    cors_kwargs["allow_origin_regex"] = origin_regex

app.add_middleware(GZipMiddleware, minimum_size=1000)


redis_url = os.getenv("RATE_LIMIT_REDIS_URL", "")

if (
    RATE_LIMIT_ENABLED
    and redis_url
    and (
        redis_url.startswith("redis://")
        or redis_url.startswith("rediss://")
    )
):
    app.add_middleware(RateLimitMiddleware)
    print("Redis Rate Limiter Enabled")
else:
    print("Redis Rate Limiter Disabled")

_service_start_time = time.time()
_metrics = {
    "http_requests_total": 0,
    "http_requests_errors_total": 0,
    "http_request_duration_seconds_sum": 0.0,
}


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Content-Security-Policy", "default-src 'self'")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")

    forwarded_proto = request.headers.get("X-Forwarded-Proto", "")
    if request.url.scheme == "https" or forwarded_proto.lower() == "https":
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")

    return response


@app.middleware("http")
async def request_timing_middleware(request: Request, call_next):
    started = time.perf_counter()
    response = None

    try:
        response = await call_next(request)
        return response
    except Exception as exc:
        _metrics["http_requests_errors_total"] += 1
        error_logger.error(
            "Unhandled request error",
            path=request.url.path,
            method=request.method,
            error=str(exc),
        )
        raise
    finally:
        elapsed = time.perf_counter() - started
        _metrics["http_requests_total"] += 1
        _metrics["http_request_duration_seconds_sum"] += elapsed

        if response is not None:
            response.headers["X-Process-Time"] = f"{elapsed:.4f}s"

        request_logger.info(
            "request_complete",
            method=request.method,
            path=request.url.path,
            duration_ms=round(elapsed * 1000, 2),
            status_code=getattr(response, "status_code", 500),
        )


def _infer_table_and_record(path: str) -> tuple[str, str | None]:
    segments = [segment for segment in path.strip("/").split("/") if segment]
    if not segments:
        return "root", None

    if len(segments) >= 4 and segments[:2] == ["api", "drafts"]:
        table_name = "autosave_drafts"
        return table_name, segments[3]
    if len(segments) >= 2 and segments[0] == "workflows":
        table_name = segments[1]
    elif len(segments) >= 3 and segments[0] == "documents" and segments[1] == "entity":
        table_name = segments[2]
    else:
        table_name = segments[0]

    record_id = next((segment for segment in segments if segment.isdigit()), None)
    return table_name, record_id


def _extract_user_id_from_bearer(auth_header: str | None) -> int | None:
    if not auth_header or not auth_header.lower().startswith("bearer "):
        return None

    token = auth_header.split(" ", 1)[1].strip()
    if not token:
        return None

    try:
        payload = decode_token(token)
        return int(payload.sub)
    except (TokenError, RuntimeError, ValueError):
        return None


@app.middleware("http")
async def immutable_audit_log_middleware(request: Request, call_next):
    method = request.method.upper()
    path = request.url.path

    old_value = None
    raw_body = b""
    if method in {"POST", "PUT", "PATCH", "DELETE"}:
        raw_body = await request.body()
        if is_autosave_draft_path(path):
            old_value = autosave_request_audit_metadata(path, raw_body)
        elif is_profile_history_path(path):
            old_value = profile_history_request_audit_metadata(path, raw_body)
        elif raw_body:
            try:
                old_value = json.loads(raw_body.decode("utf-8"))
            except Exception:
                old_value = raw_body.decode("utf-8", errors="ignore")

        # Rehydrate request body for downstream handlers after it is read once.
        async def receive():
            return {"type": "http.request", "body": raw_body, "more_body": False}

        request = Request(request.scope, receive)

    response = await call_next(request)

    response_payload = {"status_code": response.status_code}
    response_body = b""
    if hasattr(response, "body_iterator"):
        chunks = [chunk async for chunk in response.body_iterator]
        response_body = b"".join(chunks)
        if response_body:
            try:
                response_payload = json.loads(response_body.decode("utf-8"))
            except Exception:
                response_payload = {
                    "status_code": response.status_code,
                    "body": response_body.decode("utf-8", errors="ignore"),
                }

        response = Response(
            content=response_body,
            status_code=response.status_code,
            headers=dict(response.headers),
            media_type=response.media_type,
        )

    if is_autosave_draft_path(path):
        response_payload = autosave_response_audit_metadata(
            response_payload,
            response.status_code,
        )
    elif is_profile_history_path(path):
        response_payload = profile_history_response_audit_metadata(
            response_payload,
            response.status_code,
        )

    table_name, record_id = _infer_table_and_record(path)
    user_id = _extract_user_id_from_bearer(request.headers.get("Authorization"))
    ip_address = (request.headers.get("X-Forwarded-For") or request.client.host if request.client else None)
    device = request.headers.get("User-Agent")

    db = SessionLocal()
    try:
        write_audit_log(
            db,
            user_id=user_id,
            action=f"{method} {path}",
            table_name=table_name,
            record_id=record_id,
            old_value=old_value,
            new_value=response_payload,
            ip_address=ip_address,
            device=device,
        )
    except Exception:
        # Audit failure should not break API availability.
        pass
    finally:
        db.close()

    return response


@app.middleware("http")
async def unhandled_exception_boundary(request: Request, call_next):
    try:
        return await call_next(request)
    except Exception:
        error_logger.exception(
            "Unhandled request exception",
            method=request.method,
            path=request.url.path,
        )
        return Response(
            content=json.dumps({"detail": "Internal server error"}),
            media_type="application/json",
            status_code=500,
        )


app.add_middleware(ApiPathCompatibilityMiddleware)
app.add_middleware(CORSMiddleware, **cors_kwargs)

app.include_router(driver_router)
app.include_router(dashboard_router)
app.include_router(ai_router)
app.include_router(page_assistant_router)
app.include_router(fleet_operations_router)
app.include_router(lease_router)
app.include_router(database_router)
app.include_router(workflow_router)
app.include_router(documents_router)
app.include_router(audit_logs_router)
app.include_router(notifications_router)
app.include_router(apple_auth_router)
app.include_router(security_router, prefix="/api")
app.include_router(security_admin_router, prefix="/api")
app.include_router(autosave_drafts_router, prefix="/api")
app.include_router(profile_history_router, prefix="/api")
app.include_router(profile_monthly_snapshots_router, prefix="/api")
app.include_router(life_protect_router, prefix="/api")
app.include_router(profile_search_router, prefix="/api")


app.include_router(
    loan_router,
    prefix="/api",
    tags=["Loan Origination"],
)
app.include_router(
    subscriptions_router,
    prefix="/api",
)
app.include_router(
    paymongo_router,
    prefix="/api",
)
app.include_router(
    paypal_router,
    prefix="/api",
)


@app.api_route("/", methods=["GET", "HEAD"])
def home():
    return {
        "message": "QT Fleet API Running"
    }


@app.get("/app-ads.txt", response_class=Response)
def app_ads():
    return Response(
        content="google.com, pub-2001944410031596, DIRECT, f08c47fec0942fa0\n",
        media_type="text/plain",
    )


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "uptime_seconds": int(time.time() - _service_start_time),
    }


@app.get("/ready")
def ready():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return {"status": "ready"}
    except Exception as exc:
        backend_logger.error("Readiness check failed", error=str(exc))
        return Response(
            content=json.dumps({"status": "not_ready", "error": str(exc)}),
            media_type="application/json",
            status_code=503,
        )


@app.get("/metrics")
def metrics():
    request_count = _metrics["http_requests_total"]
    error_count = _metrics["http_requests_errors_total"]
    duration_sum = _metrics["http_request_duration_seconds_sum"]
    avg_duration = duration_sum / request_count if request_count else 0.0

    lines = [
        "# TYPE http_requests_total counter",
        f"http_requests_total {request_count}",
        "# TYPE http_requests_errors_total counter",
        f"http_requests_errors_total {error_count}",
        "# TYPE http_request_duration_seconds_sum counter",
        f"http_request_duration_seconds_sum {duration_sum}",
        "# TYPE http_request_duration_seconds_avg gauge",
        f"http_request_duration_seconds_avg {avg_duration}",
        "# TYPE app_uptime_seconds gauge",
        f"app_uptime_seconds {int(time.time() - _service_start_time)}",
    ]
    return Response(content="\n".join(lines) + "\n", media_type="text/plain; version=0.0.4")
