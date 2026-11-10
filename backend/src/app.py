from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.responses import JSONResponse, Response

from api.deps import require_authentication
from api.routes import admin, ai, config, dashboard, health, market, portfolio
from core.errors import AppError
from core.secrets import frontend_origins

logger = logging.getLogger("ai_stock_trading")

app = FastAPI(
    title="AI Stock Trading API",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

_ALLOWED_HEADERS = "Authorization, Content-Type, X-API-Key"
_ALLOWED_METHODS = "GET, POST, OPTIONS"


def _request_env(request: Request) -> Any:
    env = request.scope.get("env")
    if env is None:
        env = getattr(request.app.state, "env", None)
    return env


def _cors_headers(origin: str) -> dict[str, str]:
    return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": _ALLOWED_METHODS,
        "Access-Control-Allow-Headers": _ALLOWED_HEADERS,
        "Access-Control-Max-Age": "600",
        "Vary": "Origin",
    }


@app.middleware("http")
async def security_and_cors(request: Request, call_next):
    origin = request.headers.get("origin")
    allowed_origins = frontend_origins(_request_env(request))
    origin_allowed = bool(origin and origin.rstrip("/") in allowed_origins)

    if request.method == "OPTIONS":
        if origin_allowed:
            return Response(status_code=204, headers=_cors_headers(origin or ""))
        return JSONResponse(
            {"detail": "Origin is not permitted."},
            status_code=403,
        )

    response = await call_next(request)
    if origin_allowed:
        response.headers.update(_cors_headers(origin or ""))
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("X-Frame-Options", "DENY")
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


@app.exception_handler(AppError)
async def app_error_handler(_request: Request, exc: AppError) -> JSONResponse:
    headers = {}
    if exc.status_code == 401:
        headers["WWW-Authenticate"] = "Bearer"
    return JSONResponse(
        {"detail": exc.message, "code": exc.code},
        status_code=exc.status_code,
        headers=headers,
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled API error: %s", type(exc).__name__)
    return JSONResponse(
        {"detail": "An unexpected server error occurred.", "code": "internal_error"},
        status_code=500,
    )


app.include_router(health.router, prefix="/api")

protected_router = APIRouter(dependencies=[Depends(require_authentication)])
protected_router.include_router(dashboard.router)
protected_router.include_router(portfolio.router)
protected_router.include_router(market.router)
protected_router.include_router(ai.router)
protected_router.include_router(config.router)
protected_router.include_router(admin.router)
app.include_router(protected_router, prefix="/api")
