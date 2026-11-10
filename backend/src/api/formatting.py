from __future__ import annotations

from decimal import Decimal
from typing import Any

from core.serialization import json_dict, json_list
from models.config import LlmConfig
from models.domain import Account, Position


def as_float(value: Any, default: float = 0.0) -> float:
    try:
        return float(Decimal(str(value)))
    except Exception:
        return default


def money(value: Any) -> float:
    return round(as_float(value), 2)


def percent_from_fraction(value: Any) -> float:
    return round(as_float(value) * 100, 4)


def account_to_dict(account: Account, *, initial_equity: Decimal | None = None) -> dict[str, Any]:
    total_pl = (
        account.equity - initial_equity
        if initial_equity is not None
        else account.equity - account.last_equity
    )
    total_return = (
        total_pl / initial_equity
        if initial_equity is not None and initial_equity > 0
        else Decimal("0")
    )
    return {
        "equity": money(account.equity),
        "last_equity": money(account.last_equity),
        "cash": money(account.cash),
        "buying_power": money(account.buying_power),
        "portfolio_value": money(account.portfolio_value),
        "long_market_value": money(account.long_market_value),
        "short_market_value": money(account.short_market_value),
        "currency": account.currency,
        "status": account.status,
        "daily_pl": money(account.daily_pl),
        "daily_return_percentage": percent_from_fraction(account.daily_return),
        "total_pl": money(total_pl),
        "total_return_percentage": percent_from_fraction(total_return),
    }


def position_to_dict(
    position: Position,
    *,
    equity: Decimal,
    company_name: str | None = None,
) -> dict[str, Any]:
    allocation = (position.market_value / equity) if equity > 0 else Decimal("0")
    return {
        "symbol": position.symbol,
        "company_name": company_name or position.company_name or position.symbol,
        "quantity": as_float(position.quantity),
        "side": position.side,
        "average_entry_price": money(position.average_entry_price),
        "current_price": money(position.current_price),
        "market_value": money(position.market_value),
        "cost_basis": money(position.cost_basis),
        "unrealized_pl": money(position.unrealized_pl),
        "unrealized_pl_percentage": percent_from_fraction(position.unrealized_pl_percentage),
        "allocation_percentage": percent_from_fraction(allocation),
        "change_today_percentage": percent_from_fraction(position.change_today),
    }


def order_to_dict(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row.get("id"),
        "alpaca_order_id": row.get("alpaca_order_id"),
        "client_order_id": row.get("client_order_id"),
        "run_id": row.get("run_id"),
        "decision_id": row.get("ai_decision_id"),
        "symbol": row.get("symbol"),
        "side": str(row.get("side", "")).upper(),
        "quantity": as_float(row.get("quantity")),
        "notional": money(row.get("notional")),
        "order_type": row.get("order_type"),
        "status": row.get("status"),
        "filled_avg_price": as_float(row.get("filled_avg_price")) or None,
        "filled_quantity": as_float(row.get("filled_quantity")) or None,
        "realized_pl": money(row.get("realized_pl")) if row.get("realized_pl") else None,
        "realized_pl_percentage": as_float(row.get("realized_pl_pct"))
        if row.get("realized_pl_pct") is not None
        else None,
        "submitted_at": row.get("submitted_at"),
        "filled_at": row.get("filled_at"),
        "created_at": row.get("created_at"),
        "error_message": row.get("error_message"),
    }


def decision_to_dict(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row.get("id"),
        "run_id": row.get("run_id"),
        "symbol": row.get("symbol"),
        "action": row.get("action"),
        "proposed_notional": money(row.get("proposed_notional")),
        "confidence": as_float(row.get("confidence")),
        "summary": row.get("summary"),
        "bullish_factors": json_list(row.get("bullish_factors")),
        "bearish_factors": json_list(row.get("bearish_factors")),
        "risks": json_list(row.get("risks")),
        "market_evidence": json_dict(row.get("market_evidence")),
        "risk_status": row.get("risk_status"),
        "risk_reason": row.get("risk_reason"),
        "provider_id": row.get("provider_id"),
        "model_id": row.get("model_id"),
        "model_display_name": row.get("model_display_name"),
        "created_at": row.get("created_at"),
    }


def run_to_dict(
    row: dict[str, Any],
    *,
    decisions: list[dict[str, Any]] | None = None,
    orders: list[dict[str, Any]] | None = None,
    include_context: bool = False,
) -> dict[str, Any]:
    model_snapshot = json_dict(row.get("model_config_snapshot"))
    payload = {
        "id": row.get("id"),
        "trigger_type": row.get("trigger_type"),
        "scheduled_at": row.get("scheduled_at"),
        "started_at": row.get("started_at"),
        "completed_at": row.get("completed_at"),
        "status": row.get("status"),
        "market_status": row.get("market_status"),
        "symbols_analyzed": json_list(row.get("symbols_analyzed")),
        "market_assessment": row.get("market_assessment"),
        "portfolio_assessment": row.get("portfolio_assessment"),
        "model": {
            "provider_id": model_snapshot.get("provider_id"),
            "model_id": model_snapshot.get("model_id"),
            "display_name": model_snapshot.get("display_name"),
        },
        "error_message": row.get("error_message"),
        "created_at": row.get("created_at"),
        "decisions": [decision_to_dict(item) for item in decisions or []],
        "orders": [order_to_dict(item) for item in orders or []],
    }
    if include_context:
        payload["context_snapshot"] = json_dict(row.get("context_snapshot"))
    return payload


def llm_config_to_dict(config: LlmConfig, *, credential_configured: bool) -> dict[str, Any]:
    return config.public_dict(credential_configured=credential_configured)
