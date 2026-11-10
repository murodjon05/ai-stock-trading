from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal

from fastapi import APIRouter, Request
from pydantic import BaseModel

from api.deps import get_alpaca, get_env, get_repositories
from core.clock import iso_now
from core.errors import (
    AppError,
    ConfigurationError,
    ConflictError,
    LlmResponseError,
    SkipCycle,
    ValidationAppError,
)
from core.serialization import json_dumps
from models.config import TradingConfig
from services.llm.client import OpenAICompatibleClient, connectivity_json_is_ok
from services.llm.config import LlmConfigService
from services.llm.prompts import build_connectivity_messages
from services.trading.engine import TradingEngine

router = APIRouter(prefix="/admin", tags=["admin"])

# Allow small paper-account drift (for example, P/L from a local test run) while
# still rejecting a genuinely different starting balance.
FRESH_START_TOLERANCE_PERCENTAGE = Decimal("0.01")
FRESH_START_TOLERANCE_MINIMUM = Decimal("1.00")


class ConfirmationBody(BaseModel):
    confirm: bool = False


async def _audit(request: Request, event_type: str, message: str, **metadata) -> None:
    await get_repositories(request).audit.log(
        created_at=iso_now(),
        event_type=event_type,
        message=message,
        metadata_json=json_dumps(metadata),
    )


@router.post("/llm/test")
async def test_llm(request: Request) -> dict:
    repositories = get_repositories(request)
    env = get_env(request)
    service = LlmConfigService(env, repositories)
    try:
        config = await service.load_active()
        api_key = service.api_key(config)
        client = OpenAICompatibleClient(config, api_key)
        completion = client.complete(build_connectivity_messages())
        if not connectivity_json_is_ok(completion.content):
            raise LlmResponseError(
                "The selected model responded, but not with the expected connectivity JSON."
            )
    except AppError as exc:
        await _audit(
            request,
            "llm_test_failed",
            "The LLM connectivity test failed.",
            code=exc.code,
        )
        raise
    await _audit(
        request,
        "llm_test_succeeded",
        "The LLM connectivity test succeeded.",
        provider_id=config.provider_id,
        model_id=config.model_id,
        latency_ms=completion.latency_ms,
    )
    return {
        "success": True,
        "provider_id": config.provider_id,
        "model_id": config.model_id,
        "display_name": config.display_name,
        "latency_ms": completion.latency_ms,
    }


@router.post("/trading/run-once")
async def run_once(request: Request, body: ConfirmationBody) -> dict:
    if not body.confirm:
        raise ValidationAppError("Manual execution requires explicit confirmation.")
    await _audit(
        request,
        "manual_run_requested",
        "A manual trading cycle was requested.",
    )
    engine = TradingEngine(get_env(request))
    try:
        result = await engine.trigger(
            trigger_type="manual",
            scheduled_at=datetime.now(tz=UTC),
            enforce_interval=False,
        )
    except SkipCycle as exc:
        raise ConflictError(exc.reason) from exc
    return {
        "status": result.status,
        "run_id": result.run_id,
        "message": result.message,
        "decision_count": result.decision_count,
        "order_count": result.order_count,
    }


@router.post("/trading/pause")
async def pause_trading(request: Request) -> dict:
    repositories = get_repositories(request)
    await repositories.trading_config.set_trading_enabled(False, iso_now())
    await _audit(
        request,
        "trading_paused",
        "Automated trading was paused by an authenticated administrator.",
    )
    return {"trading_enabled": False, "status": "paused"}


@router.post("/trading/resume")
async def resume_trading(request: Request, body: ConfirmationBody) -> dict:
    if not body.confirm:
        raise ValidationAppError("Resuming automated trading requires explicit confirmation.")
    repositories = get_repositories(request)
    row = await repositories.trading_config.get_row()
    if not row:
        raise ConfigurationError("Trading configuration is missing from D1.")
    try:
        config = TradingConfig.from_row(row)
    except Exception as exc:
        raise ConfigurationError("The trading configuration in D1 is invalid.") from exc

    llm_service = LlmConfigService(get_env(request), repositories)
    await llm_service.load_active()

    alpaca = get_alpaca(request)
    account = alpaca.verify_paper_account()
    if account.currency.upper() != "USD":
        raise ConfigurationError("The Alpaca paper account currency must be USD.")
    existing_orders = await repositories.orders.list(limit=50)
    has_broker_activity = any(
        str(order.get("status", "")).lower()
        not in {"rejected", "submit_failed", "submission_uncertain"}
        for order in existing_orders
    )
    if not has_broker_activity:
        difference = abs(account.equity - config.initial_equity_usd)
        tolerance = max(
            FRESH_START_TOLERANCE_MINIMUM,
            config.initial_equity_usd * FRESH_START_TOLERANCE_PERCENTAGE,
        )
        if difference > tolerance:
            raise ConfigurationError(
                "This appears to be a fresh start, but the Alpaca paper account equity "
                f"(${account.equity}) does not match the configured initial equity "
                f"(${config.initial_equity_usd}) within the allowed 1% tolerance. Reset the "
                "paper account to the configured starting balance, or align "
                "trading_config.initial_equity_usd in D1, before enabling autonomous trading."
            )

    await repositories.trading_config.set_trading_enabled(True, iso_now())
    await _audit(
        request,
        "trading_resumed",
        "Automated trading was resumed after account and configuration checks.",
        equity=float(account.equity),
        initial_equity=float(config.initial_equity_usd),
    )
    return {
        "trading_enabled": True,
        "status": "active",
        "account_verified": True,
        "paper_endpoint": "paper-api.alpaca.markets",
        "equity": float(account.equity),
        "initial_equity_usd": float(config.initial_equity_usd),
    }
