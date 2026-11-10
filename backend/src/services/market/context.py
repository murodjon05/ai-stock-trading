from __future__ import annotations

from datetime import UTC, datetime, timedelta

from core.errors import AlpacaError, MarketDataError
from core.serialization import json_dict
from models.config import TradingConfig
from models.domain import (
    MarketClock,
    MarketContext,
    Position,
    SymbolMarketData,
)
from services.alpaca.client import AlpacaPaperClient
from services.market.indicators import (
    average_volume,
    percentage_return,
    relative_volume,
    rsi,
    simple_moving_average,
)


class MarketContextService:
    def __init__(self, alpaca: AlpacaPaperClient):
        self.alpaca = alpaca

    def build(
        self,
        config: TradingConfig,
        positions: list[Position],
        clock: MarketClock,
    ) -> MarketContext:
        universe: list[str] = []
        for symbol in [*config.watchlist, *(position.symbol for position in positions)]:
            normalized = symbol.upper()
            if normalized not in universe:
                universe.append(normalized)

        snapshot_symbols = list(universe)
        if "SPY" not in snapshot_symbols:
            snapshot_symbols.append("SPY")

        try:
            snapshots = self.alpaca.get_snapshots(snapshot_symbols)
        except (MarketDataError, AlpacaError) as exc:
            raise MarketDataError("Market quotes could not be retrieved from Alpaca.") from exc

        failures: list[str] = []
        missing = [symbol for symbol in universe if symbol not in snapshots]
        if len(missing) == len(universe):
            raise MarketDataError("No market quotes were available for the configured universe.")
        failures.extend(f"{symbol}: quote unavailable" for symbol in missing)

        start = (datetime.now(tz=UTC) - timedelta(days=140)).date().isoformat()
        try:
            daily_bars = self.alpaca.get_bars_many(
                universe,
                timeframe="1Day",
                start=start,
                limit=80,
            )
        except (MarketDataError, AlpacaError):
            daily_bars = {symbol: [] for symbol in universe}
            failures.append("daily historical bars unavailable")

        news_by_symbol: dict[str, list] = {symbol: [] for symbol in universe}
        try:
            news_by_symbol.update(self.alpaca.get_news(universe, limit=20))
        except (MarketDataError, AlpacaError):
            failures.append("recent news unavailable")

        symbol_data: dict[str, SymbolMarketData] = {}
        for symbol in universe:
            quote = snapshots.get(symbol)
            if quote is None:
                continue
            candles = daily_bars.get(symbol, [])
            symbol_data[symbol] = SymbolMarketData(
                symbol=symbol,
                quote=quote,
                sma_20=simple_moving_average(candles, 20),
                sma_50=simple_moving_average(candles, 50),
                rsi_14=rsi(candles),
                return_5d=percentage_return(candles, 5),
                return_20d=percentage_return(candles, 20),
                average_volume_20d=average_volume(candles, 20),
                relative_volume=relative_volume(candles, 20),
                news=news_by_symbol.get(symbol, []),
            )

        benchmark = snapshots.get("SPY")
        context = MarketContext(
            as_of=datetime.now(tz=UTC).isoformat(),
            symbols=symbol_data,
            benchmark=benchmark,
            market_clock=clock,
            failures=failures,
        )
        return context

    @staticmethod
    def evidence_for(context: MarketContext, symbol: str) -> dict:
        data = context.symbols.get(symbol)
        return data.compact_dict() if data else {"symbol": symbol, "available": False}

    @staticmethod
    def context_snapshot(context: MarketContext) -> dict:
        return context.compact_dict()

    @staticmethod
    def parse_existing_snapshot(value: str | None) -> dict:
        return json_dict(value)
