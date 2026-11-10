from __future__ import annotations

from fastapi import APIRouter, Request

from core.clock import iso_now

router = APIRouter(tags=["health"])


@router.get("/health")
async def health(request: Request) -> dict:
    env = request.scope.get("env") or getattr(request.app.state, "env", None)
    database_status = "ok"
    if env is None or getattr(env, "DB", None) is None:
        database_status = "unconfigured"
    else:
        try:
            await env.DB.prepare("SELECT 1 AS ok").first()
        except Exception:
            database_status = "error"
    return {
        "status": "ok" if database_status == "ok" else "degraded",
        "database": database_status,
        "timestamp": iso_now(),
    }
