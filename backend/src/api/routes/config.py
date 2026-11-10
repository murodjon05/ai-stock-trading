from __future__ import annotations

from fastapi import APIRouter, Request

from api.deps import get_env, get_repositories
from api.formatting import llm_config_to_dict
from core.errors import ConfigurationError, LlmConfigurationError, NotFoundError
from core.secrets import provider_secret_configured
from models.config import LlmConfig, TradingConfig

router = APIRouter(prefix="/config", tags=["config"])


@router.get("/llm")
async def get_llm_config(request: Request) -> dict:
    repositories = get_repositories(request)
    env = get_env(request)
    row = await repositories.llm_config.get_row()
    if not row:
        raise NotFoundError("No LLM configuration is present.")
    try:
        config = LlmConfig.from_row(row)
    except Exception as exc:
        raise LlmConfigurationError(
            "The active LLM configuration is invalid. Check llm_config in D1."
        ) from exc
    return llm_config_to_dict(
        config,
        credential_configured=provider_secret_configured(env, config.api_key_secret_name),
    )


@router.get("/trading")
async def get_trading_config(request: Request) -> dict:
    repositories = get_repositories(request)
    row = await repositories.trading_config.get_row()
    if not row:
        raise NotFoundError("No trading configuration is present.")
    try:
        config = TradingConfig.from_row(row)
    except Exception as exc:
        raise ConfigurationError(
            "The trading configuration is invalid. Check trading_config in D1."
        ) from exc
    return config.public_dict()
