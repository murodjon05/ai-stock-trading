from __future__ import annotations

from typing import Any

from core.errors import ConfigurationError
from core.validation import ALLOWED_SECRET_NAMES


def env_value(env: Any, name: str) -> str | None:
    """Read a Worker binding without allowing arbitrary dynamic access."""
    if env is None:
        return None
    value: Any = None
    if isinstance(env, dict):
        value = env.get(name)
    else:
        try:
            value = getattr(env, name, None)
        except AttributeError:
            value = None
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def resolve_provider_secret(env: Any, secret_name: str) -> str:
    if secret_name not in ALLOWED_SECRET_NAMES:
        raise ConfigurationError("The configured LLM credential alias is not allowed.")
    value = env_value(env, secret_name)
    if not value:
        raise ConfigurationError(
            f"The Worker Secret referenced by the active LLM configuration ({secret_name}) "
            "is not configured."
        )
    return value


def provider_secret_configured(env: Any, secret_name: str) -> bool:
    if secret_name not in ALLOWED_SECRET_NAMES:
        return False
    return env_value(env, secret_name) is not None


def require_api_token(env: Any) -> str:
    token = env_value(env, "API_AUTH_TOKEN")
    if not token:
        raise ConfigurationError(
            "API authentication is not configured. Set the API_AUTH_TOKEN Worker Secret."
        )
    return token


def alpaca_credentials(env: Any) -> tuple[str, str]:
    key = env_value(env, "ALPACA_API_KEY")
    secret = env_value(env, "ALPACA_SECRET_KEY")
    if not key or not secret:
        raise ConfigurationError(
            "Alpaca credentials are not configured. Set ALPACA_API_KEY and ALPACA_SECRET_KEY."
        )
    return key, secret


def frontend_origins(env: Any) -> list[str]:
    raw = env_value(env, "FRONTEND_ORIGINS") or ""
    origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    environment = (env_value(env, "ENVIRONMENT") or "development").lower()
    if environment != "production":
        defaults = ["http://localhost:5173", "http://127.0.0.1:5173"]
        for origin in defaults:
            if origin not in origins:
                origins.append(origin)
    return origins
