import hmac

from fastapi import Request

from core.errors import AuthenticationError
from core.secrets import env_value, require_api_token


def get_request_env(request: Request):
    env = request.scope.get("env")
    if env is None:
        env = getattr(request.app.state, "env", None)
    return env


def require_authentication(request: Request) -> None:
    env = get_request_env(request)
    expected = require_api_token(env)
    supplied = request.headers.get("x-api-key") or ""
    if not supplied:
        supplied = request.headers.get("authorization") or ""
    if supplied.lower().startswith("bearer "):
        supplied = supplied[7:].strip()
    if not supplied or not hmac.compare_digest(supplied, expected):
        raise AuthenticationError("A valid API access token is required.")


def environment(request: Request) -> str:
    env = get_request_env(request)
    return env_value(env, "ENVIRONMENT") or "development"
