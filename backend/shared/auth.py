"""JWT auth, admission tokens, internal service auth, and CORS helpers."""
import hmac
import os
from datetime import datetime, timedelta, timezone
from typing import Literal
import jwt
from passlib.context import CryptContext
from fastapi import HTTPException, status, Depends, Header
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

_DEV_JWT_FALLBACK = "flashgate-dev-secret-change-in-production"
_DEV_INTERNAL_FALLBACK = "flashgate-internal-dev-secret"
_KNOWN_JWT_PLACEHOLDERS = {
    _DEV_JWT_FALLBACK,
    "change-this-to-a-random-64-char-string-before-production",
}


def is_production() -> bool:
    """Return True when running in a production environment."""
    env = os.getenv("ENVIRONMENT", os.getenv("APP_ENV", "development")).strip().lower()
    return env in ("production", "prod")


def _load_jwt_secret() -> str:
    secret = os.getenv("JWT_SECRET", "").strip().strip('"').strip("'")
    if is_production():
        if not secret or secret in _KNOWN_JWT_PLACEHOLDERS:
            raise RuntimeError("JWT_SECRET must be set to a strong secret in production")
        return secret
    return secret or _DEV_JWT_FALLBACK


def _load_internal_secret() -> str:
    secret = os.getenv("INTERNAL_SERVICE_SECRET", "").strip().strip('"').strip("'")
    if is_production():
        if not secret or secret == _DEV_INTERNAL_FALLBACK:
            raise RuntimeError("INTERNAL_SERVICE_SECRET must be set in production")
        return secret
    return secret or _DEV_INTERNAL_FALLBACK


SECRET_KEY = _load_jwt_secret()
INTERNAL_SECRET = _load_internal_secret()
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60
REFRESH_TOKEN_EXPIRE_DAYS = 30
ADMISSION_TOKEN_EXPIRE_MINUTES = 10

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
bearer_scheme = HTTPBearer()


def hash_password(plain: str) -> str:
    return pwd_context.hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def create_access_token(
    subject: str,
    role: Literal["buyer", "organizer"],
    expires_delta: timedelta | None = None,
) -> str:
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES))
    payload = {
        "sub": subject,
        "role": role,
        "exp": expire,
        "iat": now,
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def create_refresh_token(subject: str, role: Literal["buyer", "organizer"]) -> str:
    return create_access_token(
        subject, role, expires_delta=timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS)
    )


def create_admission_token(
    user_id: str,
    event_id: str,
    expires_delta: timedelta | None = None,
) -> str:
    """Mint a short-lived event-scoped admission token for checkout holds."""
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=ADMISSION_TOKEN_EXPIRE_MINUTES))
    payload = {
        "sub": str(user_id),
        "role": "buyer",
        "scope": "admission",
        "event_id": str(event_id),
        "exp": expire,
        "iat": now,
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def verify_admission_token(
    token: str,
    expected_event_id: str,
    expected_user_id: str,
) -> dict:
    """Verify signature, buyer role, admission scope, event_id, and user_id."""
    if not token:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admission token required",
        )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admission token expired",
        )
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid admission token",
        )

    if (
        payload.get("role") != "buyer"
        or payload.get("scope") != "admission"
        or payload.get("event_id") != str(expected_event_id)
        or payload.get("sub") != str(expected_user_id)
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid admission token scope or claims",
        )
    return payload


def verify_internal_secret(
    x_internal_secret: str | None = Header(default=None, alias="X-Internal-Secret"),
) -> None:
    """Validate internal service-to-service secret via constant-time comparison."""
    if not x_internal_secret or not hmac.compare_digest(x_internal_secret, INTERNAL_SECRET):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid or missing internal service secret",
        )


def get_cors_origins() -> list[str]:
    """Read ALLOWED_ORIGINS env var without allowing wildcard with credentials."""
    raw = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:8000")
    origins = [origin.strip() for origin in raw.split(",") if origin.strip() and origin.strip() != "*"]
    return origins or ["http://localhost:3000", "http://localhost:8000"]


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token expired",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token",
            headers={"WWW-Authenticate": "Bearer"},
        )


def get_current_buyer(
    creds: HTTPAuthorizationCredentials = Depends(bearer_scheme),
) -> str:
    payload = decode_token(creds.credentials)
    if payload.get("role") != "buyer":
        raise HTTPException(status_code=403, detail="Buyer token required")
    return payload["sub"]


def get_current_organizer(
    creds: HTTPAuthorizationCredentials = Depends(bearer_scheme),
) -> str:
    payload = decode_token(creds.credentials)
    if payload.get("role") != "organizer":
        raise HTTPException(status_code=403, detail="Organizer token required")
    return payload["sub"]


def get_current_user_optional(
    creds: HTTPAuthorizationCredentials | None = Depends(HTTPBearer(auto_error=False)),
) -> str | None:
    if creds is None:
        return None
    try:
        payload = decode_token(creds.credentials)
        return payload.get("sub")
    except HTTPException:
        return None
