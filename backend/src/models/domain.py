from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any

from core.serialization import decimal_value


@dataclass(slots=True)
class Account:
    equity: Decimal
    last_equity: Decimal
    cash: Decimal
    buying_power: Decimal
    portfolio_value: Decimal
    long_market_value: Decimal
    short_market_value: Decimal
    currency: str
    status: str
    raw: dict[str, Any] = field(default_factory=dict)

    @property
    def daily_pl(self) -> Decimal:
        return self.equity - self.last_equity

    @property
    def daily_return(self) -> Decimal:
        if self.last_equity <= 0:
            return Decimal("0")
        return self.daily_pl / self.last_equity


@dataclass(slots=True)
class Position:
    symbol: str
    quantity: Decimal
    side: str
    average_entry_price: Decimal
    current_price: Decimal
    market_value: Decimal
    cost_basis: Decimal
    unrealized_pl: Decimal
    unrealized_pl_percentage: Decimal
    change_today: Decimal = Decimal("0")
    company_name: str | None = None

    @property
    def is_long(self) -> bool:
        return self.quantity > 0


@dataclass(slots=True)
class MarketClock:
    timestamp: datetime | None
    is_open: bool
    next_open: datetime | None
    next_close: datetime | None


@dataclass(slots=True)
class Quote:
    symbol: str
    price: Decimal
    bid: Decimal
    ask: Decimal
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    previous_close: Decimal
    volume: int
    timestamp: datetime | None

    @property
    def change(self) -> Decimal:
        if self.previous_close <= 0:
            return Decimal("0")
        return self.price - self.previous_close

    @property
    def change_percentage(self) -> Decimal:
        if self.previous_close <= 0:
            return Decimal("0")
        return (self.change / self.previous_close) * Decimal("100")


@dataclass(slots=True)
class Candle:
    timestamp: str
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: int

    def as_dict(self) -> dict[str, Any]:
        return {
            "time": self.timestamp,
            "open": float(self.open),
            "high": float(self.high),
            "low": float(self.low),
            "close": float(self.close),
            "volume": self.volume,
        }


@dataclass(slots=True)
class NewsItem:
    headline: str
    source: str
    created_at: str | None
    summary: str | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "headline": self.headline,
            "source": self.source,
            "created_at": self.created_at,
        }


@dataclass(slots=True)
class SymbolMarketData:
    symbol: str
    quote: Quote
    sma_20: Decimal | None = None
    sma_50: Decimal | None = None
    rsi_14: Decimal | None = None
    return_5d: Decimal | None = None
    return_20d: Decimal | None = None
    average_volume_20d: int | None = None
    relative_volume: Decimal | None = None
    news: list[NewsItem] = field(default_factory=list)

    def compact_dict(self) -> dict[str, Any]:
        return {
            "symbol": self.symbol,
            "price": float(self.quote.price),
            "previous_close": float(self.quote.previous_close),
            "change_percentage": round(float(self.quote.change_percentage), 4),
            "day_high": float(self.quote.high),
            "day_low": float(self.quote.low),
            "volume": self.quote.volume,
            "sma_20": float(self.sma_20) if self.sma_20 is not None else None,
            "sma_50": float(self.sma_50) if self.sma_50 is not None else None,
            "rsi_14": round(float(self.rsi_14), 2) if self.rsi_14 is not None else None,
            "return_5d_percentage": round(float(self.return_5d), 4)
            if self.return_5d is not None
            else None,
            "return_20d_percentage": round(float(self.return_20d), 4)
            if self.return_20d is not None
            else None,
            "average_volume_20d": self.average_volume_20d,
            "relative_volume": round(float(self.relative_volume), 2)
            if self.relative_volume is not None
            else None,
            "recent_news": [item.as_dict() for item in self.news[:3]],
        }


@dataclass(slots=True)
class MarketContext:
    as_of: str
    symbols: dict[str, SymbolMarketData]
    benchmark: Quote | None
    market_clock: MarketClock
    failures: list[str] = field(default_factory=list)

    def compact_dict(self) -> dict[str, Any]:
        return {
            "as_of": self.as_of,
            "benchmark": {
                "symbol": "SPY",
                "price": float(self.benchmark.price) if self.benchmark else None,
                "change_percentage": round(float(self.benchmark.change_percentage), 4)
                if self.benchmark
                else None,
            },
            "market_clock": {
                "is_open": self.market_clock.is_open,
                "next_close": self.market_clock.next_close.isoformat()
                if self.market_clock.next_close
                else None,
            },
            "symbols": {symbol: data.compact_dict() for symbol, data in self.symbols.items()},
            "data_failures": self.failures,
        }


@dataclass(slots=True)
class PortfolioSnapshot:
    captured_at: str
    total_equity: Decimal
    cash: Decimal
    buying_power: Decimal
    invested_value: Decimal
    daily_pl: Decimal
    total_pl: Decimal
    daily_return: Decimal
    total_return: Decimal
    spy_price: Decimal | None


@dataclass(slots=True)
class RiskLimits:
    equity: Decimal
    cash: Decimal
    invested_value: Decimal
    daily_pl: Decimal
    peak_equity: Decimal
    market_open: bool
    max_position_percentage: Decimal
    max_portfolio_exposure: Decimal
    max_daily_loss_percentage: Decimal
    max_drawdown_percentage: Decimal
    max_open_positions: int
    max_order_notional_usd: Decimal
    min_cash_reserve_percentage: Decimal
    duplicate_window_minutes: int
    positions: list[Position]
    quotes: dict[str, Decimal]
    recent_orders: list[dict[str, Any]]
    watchlist: list[str]


def position_from_raw(raw: dict[str, Any]) -> Position:
    return Position(
        symbol=str(raw.get("symbol", "")).upper(),
        quantity=decimal_value(raw.get("qty")),
        side=str(raw.get("side", "long")),
        average_entry_price=decimal_value(raw.get("avg_entry_price")),
        current_price=decimal_value(raw.get("current_price")),
        market_value=decimal_value(raw.get("market_value")),
        cost_basis=decimal_value(raw.get("cost_basis")),
        unrealized_pl=decimal_value(raw.get("unrealized_pl")),
        unrealized_pl_percentage=decimal_value(raw.get("unrealized_plpc")),
        change_today=decimal_value(raw.get("change_today")),
    )
