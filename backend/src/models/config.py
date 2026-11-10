from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from core.clock import parse_iso
from core.serialization import decimal_value, json_list, row_to_dict
from core.validation import (
    normalize_provider_id,
    normalize_symbol,
    validate_llm_base_url,
    validate_secret_name,
)


class LlmConfig(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int = 1
    provider_id: str
    base_url: str
    model_id: str
    display_name: str
    api_key_secret_name: str
    temperature: float = Field(default=0.2, ge=0, le=2)
    max_output_tokens: int = Field(default=1800, ge=64, le=32000)
    timeout_seconds: int = Field(default=60, ge=5, le=300)
    is_active: bool = True
    updated_at: str | None = None

    @field_validator("provider_id")
    @classmethod
    def _provider(cls, value: str) -> str:
        return normalize_provider_id(value)

    @field_validator("base_url")
    @classmethod
    def _base_url(cls, value: str) -> str:
        return validate_llm_base_url(value)

    @field_validator("model_id", "display_name")
    @classmethod
    def _required_text(cls, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned:
            raise ValueError("must not be empty")
        return cleaned

    @field_validator("api_key_secret_name")
    @classmethod
    def _secret_name(cls, value: str) -> str:
        return validate_secret_name(value)

    @classmethod
    def from_row(cls, row: Any) -> LlmConfig:
        data = row_to_dict(row)
        if not data:
            raise ValueError("LLM configuration not found")
        data["is_active"] = bool(data.get("is_active", 1))
        return cls.model_validate(data)

    def snapshot(self) -> dict[str, Any]:
        return {
            "provider_id": self.provider_id,
            "model_id": self.model_id,
            "display_name": self.display_name,
            "base_url": self.base_url,
        }

    def public_dict(self, *, credential_configured: bool) -> dict[str, Any]:
        return {
            "provider_id": self.provider_id,
            "base_url": self.base_url,
            "model_id": self.model_id,
            "display_name": self.display_name,
            "api_key_secret_name": self.api_key_secret_name,
            "credential_configured": credential_configured,
            "temperature": self.temperature,
            "max_output_tokens": self.max_output_tokens,
            "timeout_seconds": self.timeout_seconds,
            "is_active": self.is_active,
            "updated_at": self.updated_at,
        }


class TradingConfig(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int = 1
    initial_equity_usd: Decimal
    target_equity_usd: Decimal
    target_period_days: int = Field(ge=1)
    decision_interval_hours: int = Field(default=1, ge=1, le=24)
    market_timezone: str = "America/New_York"
    watchlist: list[str]
    max_position_percentage: Decimal = Field(gt=0, le=1)
    max_portfolio_exposure: Decimal = Field(gt=0, le=1)
    max_daily_loss_percentage: Decimal = Field(gt=0, le=1)
    max_drawdown_percentage: Decimal = Field(gt=0, le=1)
    max_open_positions: int = Field(gt=0, le=100)
    max_order_notional_usd: Decimal = Field(gt=0)
    min_cash_reserve_percentage: Decimal = Field(ge=0, le=1)
    duplicate_order_window_minutes: int = Field(default=120, ge=0, le=1440)
    trading_enabled: bool = False
    last_cycle_at: str | None = None
    created_at: str | None = None
    updated_at: str | None = None

    @field_validator("watchlist", mode="before")
    @classmethod
    def _watchlist(cls, value: Any) -> list[str]:
        values = value if isinstance(value, list) else json_list(value)
        symbols: list[str] = []
        for item in values:
            symbol = normalize_symbol(str(item))
            if symbol not in symbols:
                symbols.append(symbol)
        if not symbols:
            raise ValueError("watchlist must contain at least one symbol")
        if len(symbols) > 20:
            raise ValueError("watchlist cannot contain more than 20 symbols")
        return symbols

    @field_validator(
        "initial_equity_usd",
        "target_equity_usd",
        "max_order_notional_usd",
        mode="before",
    )
    @classmethod
    def _decimal_strings(cls, value: Any) -> Decimal:
        return decimal_value(value)

    @field_validator(
        "max_position_percentage",
        "max_portfolio_exposure",
        "max_daily_loss_percentage",
        "max_drawdown_percentage",
        "min_cash_reserve_percentage",
        mode="before",
    )
    @classmethod
    def _decimals(cls, value: Any) -> Decimal:
        return decimal_value(value)

    @field_validator("trading_enabled", mode="before")
    @classmethod
    def _enabled(cls, value: Any) -> bool:
        if isinstance(value, str):
            return value.strip().lower() in {"1", "true", "yes", "on"}
        return bool(value)

    @model_validator(mode="after")
    def _sane_limits(self) -> TradingConfig:
        if self.target_equity_usd < self.initial_equity_usd:
            raise ValueError("target equity must be greater than or equal to initial equity")
        if self.max_position_percentage > self.max_portfolio_exposure:
            raise ValueError("max position percentage cannot exceed max portfolio exposure")
        return self

    @classmethod
    def from_row(cls, row: Any) -> TradingConfig:
        data = row_to_dict(row)
        if not data:
            raise ValueError("Trading configuration not found")
        return cls.model_validate(data)

    @property
    def target_date(self) -> datetime | None:
        created = parse_iso(self.created_at)
        if created is None:
            return None
        from datetime import timedelta

        return created + timedelta(days=self.target_period_days)

    def public_dict(self) -> dict[str, Any]:
        return {
            "initial_equity_usd": str(self.initial_equity_usd),
            "target_equity_usd": str(self.target_equity_usd),
            "target_period_days": self.target_period_days,
            "decision_interval_hours": self.decision_interval_hours,
            "market_timezone": self.market_timezone,
            "watchlist": self.watchlist,
            "max_position_percentage": str(self.max_position_percentage),
            "max_portfolio_exposure": str(self.max_portfolio_exposure),
            "max_daily_loss_percentage": str(self.max_daily_loss_percentage),
            "max_drawdown_percentage": str(self.max_drawdown_percentage),
            "max_open_positions": self.max_open_positions,
            "max_order_notional_usd": str(self.max_order_notional_usd),
            "min_cash_reserve_percentage": str(self.min_cash_reserve_percentage),
            "duplicate_order_window_minutes": self.duplicate_order_window_minutes,
            "trading_enabled": self.trading_enabled,
            "last_cycle_at": self.last_cycle_at,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }

    def policy_for_prompt(self) -> dict[str, Any]:
        return {
            "objective": {
                "initial_equity_usd": float(self.initial_equity_usd),
                "target_equity_usd": float(self.target_equity_usd),
                "target_period_days": self.target_period_days,
                "after_milestone": (
                    "Continue managing the portfolio toward further risk-adjusted gains "
                    "within the same risk limits; do not stop solely because the milestone "
                    "has been reached."
                ),
            },
            "risk_policy": {
                "max_position_percentage": float(self.max_position_percentage),
                "max_portfolio_exposure": float(self.max_portfolio_exposure),
                "max_daily_loss_percentage": float(self.max_daily_loss_percentage),
                "max_drawdown_percentage": float(self.max_drawdown_percentage),
                "max_open_positions": self.max_open_positions,
                "max_order_notional_usd": float(self.max_order_notional_usd),
                "min_cash_reserve_percentage": float(self.min_cash_reserve_percentage),
                "short_selling_allowed": False,
                "market_hours_only": True,
            },
            "watchlist": self.watchlist,
            "decision_interval_hours": self.decision_interval_hours,
        }
