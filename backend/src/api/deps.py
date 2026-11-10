from __future__ import annotations

from typing import Any

from fastapi import Request

from core.auth import require_authentication
from db.repositories import Repositories
from services.alpaca.client import AlpacaPaperClient


def get_env(request: Request) -> Any:
    env = request.scope.get("env")
    if env is None:
        env = getattr(request.app.state, "env", None)
    return env


def get_repositories(request: Request) -> Repositories:
    cached = getattr(request.state, "repositories", None)
    if cached is not None:
        return cached
    repositories = Repositories(get_env(request).DB)
    request.state.repositories = repositories
    return repositories


def get_alpaca(request: Request) -> AlpacaPaperClient:
    cached = getattr(request.state, "alpaca_client", None)
    if cached is not None:
        return cached
    client = AlpacaPaperClient(get_env(request))
    request.state.alpaca_client = client
    return client


__all__ = ["get_alpaca", "get_env", "get_repositories", "require_authentication"]
