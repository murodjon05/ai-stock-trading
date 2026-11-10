from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from fastapi import APIRouter, Query, Request

from api.deps import get_alpaca, get_env, get_repositories
from api.formatting import account_to_dict, money
from core.clock import iso, parse_iso, utc_now
from core.errors import ConfigurationError
from core.secrets import provider_secret_configured
from core.serialization import decimal_value, json_dict
from models.config import LlmConfig, TradingConfig
from services.alpaca.client import AlpacaPaperClient

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


def _next_run_at(
    config: TradingConfig,
    latest_run: dict[str, Any] | None,
    clock: Any,
    now: datetime,
) -> str | None:
    if not config.trading_enabled:
        return None
    if clock is not None and not clock.is_open:
        return iso(clock.next_open) if clock.next_open else None

    interval = timedelta(hours=config.decision_interval_hours)
    latest_scheduled = parse_iso(latest_run.get("scheduled_at")) if latest_run else None
    due = max(now, latest_scheduled + interval) if latest_scheduled else now
    candidate = due.replace(second=0, microsecond=0)
    remainder = candidate.minute % 30
    if remainder:
        candidate += timedelta(minutes=30 - remainder)
    while candidate.weekday() >= 5:
        candidate += timedelta(days=1)
        candidate = candidate.replace(hour=0, minute=0)
    if clock is not None and clock.next_close and candidate > clock.next_close:
        return iso(clock.next_open) if clock.next_open else None
    return iso(candidate)


def _fallback_account(snapshot: dict[str, Any]) -> dict[str, Any]:
    equity = decimal_value(snapshot.get("total_equity"))
    daily_pl = decimal_value(snapshot.get("daily_pl"))
    total_pl = decimal_value(snapshot.get("total_pl"))
    daily_return = decimal_value(snapshot.get("daily_return")) * 100
    total_return = decimal_value(snapshot.get("total_return")) * 100
    return {
        "equity": money(equity),
        "last_equity": money(equity - daily_pl),
        "cash": money(snapshot.get("cash")),
        "buying_power": money(snapshot.get("buying_power")),
        "portfolio_value": money(equity),
        "long_market_value": money(snapshot.get("invested_value")),
        "short_market_value": 0.0,
        "currency": "USD",
        "status": "snapshot",
        "daily_pl": money(daily_pl),
        "daily_return_percentage": round(float(daily_return), 4),
        "total_pl": money(total_pl),
        "total_return_percentage": round(float(total_return), 4),
        "source": "snapshot",
        "captured_at": snapshot.get("captured_at"),
    }


@router.get("/summary")
async def summary(request: Request) -> dict:
    repositories = get_repositories(request)
    env = get_env(request)
    now = utc_now()

    trading_row = await repositories.trading_config.get_row()
    if trading_row is None:
        raise ConfigurationError("Trading configuration is not initialized.")
    try:
        config = TradingConfig.from_row(trading_row)
    except Exception as exc:
        raise ConfigurationError("The trading configuration in D1 is invalid.") from exc

    llm_public = None
    llm_configured = False
    llm_error = None
    llm_row = await repositories.llm_config.get_row()
    if llm_row:
        try:
            llm_config = LlmConfig.from_row(llm_row)
            llm_configured = provider_secret_configured(env, llm_config.api_key_secret_name)
            llm_public = llm_config.public_dict(credential_configured=llm_configured)
        except Exception:
            llm_error = "The active LLM configuration is invalid."
    else:
        llm_error = "No LLM configuration is present."

    latest_run = None
    latest_runs = await repositories.runs.list(limit=1)
    if latest_runs:
        latest_run = latest_runs[0]
    last_success = await repositories.runs.last_successful()
    last_failure = await repositories.runs.last_failed()
    active_runs = await repositories.runs.active_since(iso(now - timedelta(minutes=20)))
    snapshot = await repositories.portfolio.latest()

    alpaca: AlpacaPaperClient = get_alpaca(request)
    account_payload = None
    alpaca_connected = False
    alpaca_error = None
    clock = None
    try:
        account = alpaca.verify_paper_account()
        account_payload = account_to_dict(account, initial_equity=config.initial_equity_usd)
        account_payload["source"] = "live"
        clock = alpaca.get_clock()
        alpaca_connected = True
    except Exception:
        alpaca_error = "Alpaca is currently unreachable or credentials are invalid."
        if snapshot:
            account_payload = _fallback_account(snapshot)

    equity = decimal_value(account_payload.get("equity")) if account_payload else None
    initial = config.initial_equity_usd
    target = config.target_equity_usd
    range_size = target - initial
    progress = None
    remaining = None
    if equity is not None and range_size > 0:
        progress = round(float(((equity - initial) / range_size) * 100), 2)
        remaining = max(0.0, round(float(target - equity), 2))

    target_date = config.target_date
    days_remaining = None
    if target_date is not None:
        days_remaining = max(0, (target_date - now).days)

    last_llm_failure = None
    if last_failure and last_failure.get("model_config_snapshot"):
        last_llm_failure = last_failure.get("completed_at")

    return {
        "account": account_payload,
        "objective": {
            "initial_equity_usd": money(initial),
            "target_equity_usd": money(target),
            "progress_percentage": progress,
            "remaining_to_target": remaining,
            "target_period_days": config.target_period_days,
            "target_date": iso(target_date) if target_date else None,
            "days_remaining": days_remaining,
        },
        "trading": {
            "enabled": config.trading_enabled,
            "status": "active" if config.trading_enabled else "paused",
            "decision_interval_hours": config.decision_interval_hours,
            "market_status": (
                "open" if clock and clock.is_open else "closed" if clock else "unknown"
            ),
            "market_open": bool(clock.is_open) if clock else None,
            "next_open": iso(clock.next_open) if clock and clock.next_open else None,
            "next_close": iso(clock.next_close) if clock and clock.next_close else None,
            "next_run_at": _next_run_at(config, latest_run, clock, now),
            "last_execution_at": latest_run.get("started_at") if latest_run else None,
            "last_successful_run_at": last_success.get("completed_at") if last_success else None,
            "last_failed_run_at": last_failure.get("completed_at") if last_failure else None,
            "active_run_id": active_runs.get("id") if active_runs else None,
            "alpaca_connected": alpaca_connected,
            "alpaca_error": alpaca_error,
            "llm_configured": llm_configured,
            "llm_error": llm_error,
            "last_llm_failure_at": last_llm_failure,
        },
        "ai_model": llm_public,
        "latest_snapshot": {
            "captured_at": snapshot.get("captured_at"),
            "total_equity": money(snapshot.get("total_equity")),
        }
        if snapshot
        else None,
        "last_run": {
            "id": latest_run.get("id"),
            "status": latest_run.get("status"),
            "started_at": latest_run.get("started_at"),
            "completed_at": latest_run.get("completed_at"),
            "model": json_dict(latest_run.get("model_config_snapshot")).get("display_name"),
            "error_message": latest_run.get("error_message"),
        }
        if latest_run
        else None,
        "server_time": iso(now),
    }


@router.get("/history")
async def history(
    request: Request,
    period: str = Query(default="1M", pattern="^(1D|1W|1M|ALL)$"),
) -> dict:
    repositories = get_repositories(request)
    now = utc_now()
    if period == "1D":
        cutoff = iso(now - timedelta(days=1))
    elif period == "1W":
        cutoff = iso(now - timedelta(days=7))
    elif period == "1M":
        cutoff = iso(now - timedelta(days=30))
    else:
        cutoff = None
    rows = await repositories.portfolio.list_since(cutoff, limit=3000)
    trading_row = await repositories.trading_config.get_row()
    config = TradingConfig.from_row(trading_row) if trading_row else None
    points = [
        {
            "captured_at": row.get("captured_at"),
            "equity": money(row.get("total_equity")),
            "cash": money(row.get("cash")),
            "invested_value": money(row.get("invested_value")),
            "daily_pl": money(row.get("daily_pl")),
            "total_pl": money(row.get("total_pl")),
            "daily_return_percentage": round(
                float(decimal_value(row.get("daily_return")) * 100), 4
            ),
            "total_return_percentage": round(
                float(decimal_value(row.get("total_return")) * 100), 4
            ),
            "spy_price": float(row["spy_price"]) if row.get("spy_price") else None,
        }
        for row in rows
    ]
    return {
        "period": period,
        "points": points,
        "initial_equity": money(config.initial_equity_usd) if config else None,
        "target_equity": money(config.target_equity_usd) if config else None,
        "benchmark": "SPY",
        "has_data": bool(points),
    }
