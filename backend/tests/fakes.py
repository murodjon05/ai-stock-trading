from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

from core.errors import LlmProviderError
from models.domain import Account, Candle, MarketClock, Position, Quote
from services.llm.schemas import parse_llm_analysis


class FakeLlm:
    def __init__(self, payload: dict | None = None, *, fail: bool = False):
        self.payload = payload or {
            "market_assessment": "Cautiously constructive.",
            "portfolio_assessment": "Risk limits leave room for a small position.",
            "decisions": [
                {
                    "symbol": "AAPL",
                    "action": "BUY",
                    "notional_usd": 500,
                    "confidence": 0.77,
                    "summary": "Positive momentum.",
                    "bullish_factors": ["Trend"],
                    "bearish_factors": ["Volatility"],
                    "risks": ["Market correction"],
                },
                {
                    "symbol": "MSFT",
                    "action": "HOLD",
                    "notional_usd": 0,
                    "confidence": 0.65,
                    "summary": "Wait for confirmation.",
                },
            ],
        }
        self.fail = fail
        self.calls: list[list[dict[str, str]]] = []

    def complete_json(self, messages):
        self.calls.append(messages)
        if self.fail:
            raise LlmProviderError("The LLM provider is unavailable.")
        return parse_llm_analysis(__import__("json").dumps(self.payload)), None


class FakeAlpaca:
    def __init__(
        self,
        *,
        equity: str = "100000.00",
        cash: str = "100000.00",
        last_equity: str = "100000.00",
        positions: list[Position] | None = None,
        market_open: bool = True,
        submit_error: Exception | None = None,
    ):
        self.equity = Decimal(equity)
        self.cash = Decimal(cash)
        self.last_equity = Decimal(last_equity)
        self.positions = positions or []
        self.market_open = market_open
        self.submit_error = submit_error
        self.submitted_orders: list[dict[str, Any]] = []
        self.order_responses: dict[str, dict[str, Any]] = {}
        self.verified = 0

    def verify_paper_account(self) -> Account:
        self.verified += 1
        invested = sum((item.market_value for item in self.positions), Decimal("0"))
        return Account(
            equity=self.equity,
            last_equity=self.last_equity,
            cash=self.cash,
            buying_power=self.cash,
            portfolio_value=self.equity,
            long_market_value=invested,
            short_market_value=Decimal("0"),
            currency="USD",
            status="ACTIVE",
        )

    def get_account(self) -> Account:
        return self.verify_paper_account()

    def get_positions(self) -> list[Position]:
        return list(self.positions)

    def get_clock(self) -> MarketClock:
        now = datetime.now(tz=UTC)
        return MarketClock(
            timestamp=now,
            is_open=self.market_open,
            next_open=now + timedelta(days=1),
            next_close=now + timedelta(hours=6),
        )

    def get_snapshots(self, symbols: list[str]) -> dict[str, Quote]:
        now = datetime.now(tz=UTC)
        result = {}
        for symbol in symbols:
            result[symbol] = Quote(
                symbol=symbol,
                price=Decimal("100"),
                bid=Decimal("99.99"),
                ask=Decimal("100.01"),
                open=Decimal("99"),
                high=Decimal("101"),
                low=Decimal("98"),
                close=Decimal("100"),
                previous_close=Decimal("99"),
                volume=1_000_000,
                timestamp=now,
            )
        return result

    def get_quote(self, symbol: str) -> Quote:
        return self.get_snapshots([symbol])[symbol]

    def get_bars_many(self, symbols, *, timeframe="1Day", start=None, limit=80):
        now = datetime.now(tz=UTC)
        result = {}
        for symbol in symbols:
            candles = []
            for index in range(60):
                day = now - timedelta(days=60 - index)
                base = Decimal("90") + Decimal(index) * Decimal("0.2")
                candles.append(
                    Candle(
                        timestamp=day.isoformat(),
                        open=base,
                        high=base + Decimal("1"),
                        low=base - Decimal("1"),
                        close=base + Decimal("0.5"),
                        volume=1_000_000 + index * 1000,
                    )
                )
            result[symbol] = candles[-limit:]
        return result

    def get_bars(self, symbol, *, timeframe="1Day", start=None, end=None, limit=300):
        return self.get_bars_many([symbol], timeframe=timeframe, start=start, limit=limit)[symbol]

    def get_news(self, symbols, *, limit=20):
        return {symbol: [] for symbol in symbols}

    def get_asset_name(self, symbol: str) -> str | None:
        return f"{symbol} Incorporated"

    def get_order_by_client_id(self, client_order_id: str):
        return self.order_responses.get(client_order_id)

    def submit_order(self, *, symbol, side, quantity, client_order_id):
        if self.submit_error:
            raise self.submit_error
        response = {
            "id": f"alpaca-{len(self.submitted_orders) + 1}",
            "client_order_id": client_order_id,
            "status": "accepted",
            "submitted_at": datetime.now(tz=UTC).isoformat(),
            "filled_qty": "0",
            "filled_avg_price": None,
            "filled_at": None,
        }
        self.submitted_orders.append(
            {
                "symbol": symbol,
                "side": side,
                "quantity": quantity,
                "client_order_id": client_order_id,
            }
        )
        self.order_responses[client_order_id] = response
        return response

    def get_orders(self, **kwargs):
        return list(self.order_responses.values())
