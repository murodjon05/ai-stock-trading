from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import httpx

from core.clock import parse_iso
from core.errors import (
    AlpacaAuthenticationError,
    AlpacaError,
    AlpacaOrderUncertainError,
    MarketDataError,
)
from core.secrets import alpaca_credentials
from core.serialization import decimal_value
from core.validation import normalize_symbol
from models.domain import (
    Account,
    Candle,
    MarketClock,
    NewsItem,
    Position,
    Quote,
    position_from_raw,
)

PAPER_TRADING_BASE_URL = "https://paper-api.alpaca.markets"
MARKET_DATA_BASE_URL = "https://data.alpaca.markets"
IEX_FEED = "iex"

ALLOWED_TIMEFRAMES = frozenset(
    {
        "1Min",
        "5Min",
        "15Min",
        "30Min",
        "1Hour",
        "4Hour",
        "1Day",
        "1Week",
    }
)


def _normalize_timestamp(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value)
    try:
        if text.endswith("Z"):
            text = f"{text[:-1]}+00:00"
        if "." in text:
            head, tail = text.split(".", 1)
            zone = ""
            for marker in ("+", "-"):
                index = tail.find(marker)
                if index >= 0:
                    zone = tail[index:]
                    tail = tail[:index]
                    break
            tail = tail[:6]
            text = f"{head}.{tail}{zone}"
        parsed = datetime.fromisoformat(text)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=UTC)
        return parsed.astimezone(UTC).isoformat().replace("+00:00", "Z")
    except ValueError:
        return text


class AlpacaPaperClient:
    """Alpaca client hard-wired to the paper trading endpoint.

    There is intentionally no configurable trading endpoint and no live-trading
    fallback.
    """

    def __init__(
        self,
        env: Any = None,
        *,
        api_key: str | None = None,
        secret_key: str | None = None,
        timeout: float = 20.0,
    ):
        if api_key is None or secret_key is None:
            key, secret = alpaca_credentials(env)
        else:
            key, secret = api_key, secret_key
        self._headers = {
            "APCA-API-KEY-ID": key,
            "APCA-API-SECRET-KEY": secret,
            "Accept": "application/json",
        }
        self._timeout = timeout
        self._asset_cache: dict[str, str | None] = {}

    @property
    def trading_base_url(self) -> str:
        return PAPER_TRADING_BASE_URL

    @property
    def market_data_base_url(self) -> str:
        return MARKET_DATA_BASE_URL

    def _get(self, url: str, params: dict[str, Any] | None = None) -> Any:
        attempts = 3
        last_exc: Exception | None = None
        for attempt in range(attempts):
            try:
                with httpx.Client(
                    timeout=self._timeout,
                    follow_redirects=False,
                    trust_env=False,
                    headers=self._headers,
                ) as client:
                    response = client.get(url, params=params)
                if (
                    response.status_code == 429 or 500 <= response.status_code < 600
                ) and attempt + 1 < attempts:
                    continue
                return self._handle_response(response)
            except (httpx.TimeoutException, httpx.NetworkError) as exc:
                last_exc = exc
                if attempt + 1 < attempts:
                    continue
                raise AlpacaError(
                    "Alpaca could not be reached before the request timed out."
                ) from exc
            except httpx.HTTPError as exc:
                raise AlpacaError("The Alpaca request failed.") from exc
        raise AlpacaError("The Alpaca request failed after retries.") from last_exc

    def _post(self, url: str, payload: dict[str, Any]) -> Any:
        try:
            with httpx.Client(
                timeout=self._timeout,
                follow_redirects=False,
                trust_env=False,
                headers=self._headers,
            ) as client:
                response = client.post(url, json=payload)
        except (httpx.TimeoutException, httpx.NetworkError) as exc:
            raise AlpacaOrderUncertainError(
                "The Alpaca order request was interrupted; its status must be reconciled."
            ) from exc
        except httpx.HTTPError as exc:
            raise AlpacaError("The Alpaca order request failed.") from exc
        return self._handle_response(response)

    def _handle_response(self, response: httpx.Response) -> Any:
        if response.status_code in {401, 403}:
            raise AlpacaAuthenticationError(
                "Alpaca rejected the configured paper-trading credentials."
            )
        if response.status_code >= 400:
            detail = self._safe_detail(response)
            raise AlpacaError(
                f"Alpaca returned HTTP {response.status_code}" + (f": {detail}" if detail else ".")
            )
        if response.status_code >= 300:
            raise AlpacaError("Alpaca returned an unexpected redirect.")
        if not response.content:
            return {}
        try:
            return response.json()
        except ValueError as exc:
            raise AlpacaError("Alpaca returned a non-JSON response.") from exc

    @staticmethod
    def _safe_detail(response: httpx.Response) -> str:
        try:
            payload = response.json()
        except ValueError:
            return ""
        if isinstance(payload, dict):
            message = payload.get("message") or payload.get("error")
            if message:
                return str(message)[:250]
        return ""

    def get_account(self) -> Account:
        data = self._get(f"{PAPER_TRADING_BASE_URL}/v2/account")
        if not isinstance(data, dict):
            raise AlpacaError("Alpaca returned an invalid account response.")
        return Account(
            equity=decimal_value(data.get("equity")),
            last_equity=decimal_value(data.get("last_equity")),
            cash=decimal_value(data.get("cash")),
            buying_power=decimal_value(data.get("buying_power")),
            portfolio_value=decimal_value(data.get("portfolio_value")),
            long_market_value=decimal_value(data.get("long_market_value")),
            short_market_value=decimal_value(data.get("short_market_value")),
            currency=str(data.get("currency", "USD")),
            status=str(data.get("status", "")),
            raw=data,
        )

    def verify_paper_account(self) -> Account:
        if self.trading_base_url != PAPER_TRADING_BASE_URL:
            raise AlpacaAuthenticationError("Alpaca trading endpoint verification failed.")
        account = self.get_account()
        if account.status.upper() != "ACTIVE":
            raise AlpacaAuthenticationError(
                "The Alpaca paper account is not active; trading is disabled."
            )
        raw = account.raw
        blocked_flags = (
            "account_blocked",
            "trading_blocked",
            "trade_suspended_by_user",
        )
        if any(str(raw.get(flag, "")).lower() == "true" for flag in blocked_flags):
            raise AlpacaAuthenticationError(
                "The Alpaca paper account has trading restrictions; trading is disabled."
            )
        return account

    def get_clock(self) -> MarketClock:
        data = self._get(f"{PAPER_TRADING_BASE_URL}/v2/clock")
        if not isinstance(data, dict):
            raise AlpacaError("Alpaca returned an invalid market clock response.")
        return MarketClock(
            timestamp=parse_iso(_normalize_timestamp(data.get("timestamp"))),
            is_open=bool(data.get("is_open")),
            next_open=parse_iso(_normalize_timestamp(data.get("next_open"))),
            next_close=parse_iso(_normalize_timestamp(data.get("next_close"))),
        )

    def get_positions(self) -> list[Position]:
        data = self._get(f"{PAPER_TRADING_BASE_URL}/v2/positions")
        if not isinstance(data, list):
            raise AlpacaError("Alpaca returned an invalid positions response.")
        positions: list[Position] = []
        for raw in data:
            if isinstance(raw, dict):
                position = position_from_raw(raw)
                if position.symbol:
                    positions.append(position)
        return positions

    def get_asset_name(self, symbol: str) -> str | None:
        symbol = normalize_symbol(symbol)
        if symbol in self._asset_cache:
            return self._asset_cache[symbol]
        try:
            data = self._get(f"{PAPER_TRADING_BASE_URL}/v2/assets/{symbol}")
        except AlpacaError:
            self._asset_cache[symbol] = None
            return None
        name = data.get("name") if isinstance(data, dict) else None
        result = str(name) if name else None
        self._asset_cache[symbol] = result
        return result

    def get_snapshots(self, symbols: list[str]) -> dict[str, Quote]:
        normalized = [normalize_symbol(symbol) for symbol in symbols]
        if not normalized:
            return {}
        data = self._get(
            f"{MARKET_DATA_BASE_URL}/v2/stocks/snapshots",
            {"symbols": ",".join(normalized), "feed": IEX_FEED},
        )
        if not isinstance(data, dict):
            raise MarketDataError("Alpaca returned an invalid snapshot response.")
        result: dict[str, Quote] = {}
        for symbol in normalized:
            raw = data.get(symbol)
            if not isinstance(raw, dict):
                continue
            quote = self._parse_snapshot(symbol, raw)
            if quote is not None:
                result[symbol] = quote
        return result

    @staticmethod
    def _parse_snapshot(symbol: str, raw: dict[str, Any]) -> Quote | None:
        latest_trade = raw.get("latestTrade") or {}
        latest_quote = raw.get("latestQuote") or {}
        daily = raw.get("dailyBar") or {}
        previous = raw.get("prevDailyBar") or {}
        minute = raw.get("minuteBar") or {}

        price = decimal_value(latest_trade.get("p") or minute.get("c") or daily.get("c"))
        if price <= 0:
            return None
        previous_close = decimal_value(previous.get("c") or daily.get("o") or price)
        return Quote(
            symbol=symbol,
            price=price,
            bid=decimal_value(latest_quote.get("bp") or price),
            ask=decimal_value(latest_quote.get("ap") or price),
            open=decimal_value(daily.get("o") or price),
            high=decimal_value(daily.get("h") or price),
            low=decimal_value(daily.get("l") or price),
            close=decimal_value(daily.get("c") or price),
            previous_close=previous_close,
            volume=int(daily.get("v") or 0),
            timestamp=parse_iso(_normalize_timestamp(latest_trade.get("t"))),
        )

    def get_quote(self, symbol: str) -> Quote:
        snapshots = self.get_snapshots([symbol])
        normalized = normalize_symbol(symbol)
        quote = snapshots.get(normalized)
        if quote is None:
            raise MarketDataError(f"No market snapshot is available for {normalized}.")
        return quote

    def get_bars(
        self,
        symbol: str,
        *,
        timeframe: str = "1Day",
        start: str | None = None,
        end: str | None = None,
        limit: int = 200,
    ) -> list[Candle]:
        symbol = normalize_symbol(symbol)
        if timeframe not in ALLOWED_TIMEFRAMES:
            raise MarketDataError("Unsupported timeframe.")
        params: dict[str, Any] = {
            "timeframe": timeframe,
            "limit": max(1, min(limit, 1000)),
            "adjustment": "split",
            "feed": IEX_FEED,
            "sort": "asc",
        }
        if start:
            params["start"] = start
        if end:
            params["end"] = end
        data = self._get(f"{MARKET_DATA_BASE_URL}/v2/stocks/{symbol}/bars", params)
        if not isinstance(data, dict):
            raise MarketDataError("Alpaca returned an invalid bars response.")
        bars = data.get("bars")
        if not isinstance(bars, list):
            return []
        return [self._parse_candle(bar) for bar in bars if isinstance(bar, dict)]

    def get_bars_many(
        self,
        symbols: list[str],
        *,
        timeframe: str = "1Day",
        start: str | None = None,
        limit: int = 80,
    ) -> dict[str, list[Candle]]:
        normalized = [normalize_symbol(symbol) for symbol in symbols]
        if not normalized:
            return {}
        if timeframe not in ALLOWED_TIMEFRAMES:
            raise MarketDataError("Unsupported timeframe.")
        results: dict[str, list[Candle]] = {symbol: [] for symbol in normalized}
        page_token: str | None = None
        for _ in range(3):
            params: dict[str, Any] = {
                "symbols": ",".join(normalized),
                "timeframe": timeframe,
                "limit": 1000,
                "adjustment": "split",
                "feed": IEX_FEED,
                "sort": "asc",
            }
            if start:
                params["start"] = start
            if page_token:
                params["page_token"] = page_token
            data = self._get(f"{MARKET_DATA_BASE_URL}/v2/stocks/bars", params)
            if not isinstance(data, dict):
                raise MarketDataError("Alpaca returned an invalid bars response.")
            bars = data.get("bars")
            if isinstance(bars, dict):
                for symbol, items in bars.items():
                    key = symbol.upper()
                    if key in results and isinstance(items, list):
                        results[key].extend(
                            self._parse_candle(item) for item in items if isinstance(item, dict)
                        )
            page_token = data.get("next_page_token")
            if not page_token:
                break
        for symbol, candles in results.items():
            results[symbol] = candles[-limit:]
        return results

    @staticmethod
    def _parse_candle(raw: dict[str, Any]) -> Candle:
        return Candle(
            timestamp=_normalize_timestamp(raw.get("t")) or "",
            open=decimal_value(raw.get("o")),
            high=decimal_value(raw.get("h")),
            low=decimal_value(raw.get("l")),
            close=decimal_value(raw.get("c")),
            volume=int(raw.get("v") or 0),
        )

    def get_news(self, symbols: list[str], *, limit: int = 20) -> dict[str, list[NewsItem]]:
        normalized = [normalize_symbol(symbol) for symbol in symbols]
        if not normalized:
            return {}
        start = (datetime.now(tz=UTC) - timedelta(days=7)).isoformat().replace("+00:00", "Z")
        data = self._get(
            f"{MARKET_DATA_BASE_URL}/v1beta1/news",
            {
                "symbols": ",".join(normalized),
                "limit": max(1, min(limit, 50)),
                "start": start,
                "sort": "desc",
                "exclude_contentless": "true",
            },
        )
        if not isinstance(data, dict):
            return {}
        articles = data.get("news")
        if not isinstance(articles, list):
            return {}
        mapped: dict[str, list[NewsItem]] = {symbol: [] for symbol in normalized}
        for article in articles:
            if not isinstance(article, dict):
                continue
            item = NewsItem(
                headline=str(article.get("headline") or "")[:300],
                source=str(article.get("source") or "")[:100],
                created_at=article.get("created_at"),
                summary=None,
            )
            if not item.headline:
                continue
            article_symbols = article.get("symbols") or []
            if not isinstance(article_symbols, list):
                continue
            for symbol in article_symbols:
                key = str(symbol).upper()
                if key in mapped and len(mapped[key]) < 3:
                    mapped[key].append(item)
        return mapped

    def submit_order(
        self,
        *,
        symbol: str,
        side: str,
        quantity: Decimal,
        client_order_id: str,
    ) -> dict[str, Any]:
        symbol = normalize_symbol(symbol)
        if side not in {"buy", "sell"}:
            raise AlpacaError("Invalid order side.")
        if quantity <= 0:
            raise AlpacaError("Order quantity must be positive.")
        payload = {
            "symbol": symbol,
            "side": side,
            "qty": format(quantity.normalize(), "f"),
            "type": "market",
            "time_in_force": "day",
            "extended_hours": False,
            "client_order_id": client_order_id,
        }
        data = self._post(f"{PAPER_TRADING_BASE_URL}/v2/orders", payload)
        if not isinstance(data, dict):
            raise AlpacaError("Alpaca returned an invalid order response.")
        return data

    def get_order_by_client_id(self, client_order_id: str) -> dict[str, Any] | None:
        try:
            data = self._get(
                f"{PAPER_TRADING_BASE_URL}/v2/orders:by_client_order_id",
                {"client_order_id": client_order_id},
            )
        except AlpacaError as exc:
            if "HTTP 404" in str(exc):
                return None
            raise
        return data if isinstance(data, dict) else None

    def get_orders(
        self,
        *,
        status: str = "all",
        limit: int = 100,
        after: str | None = None,
    ) -> list[dict[str, Any]]:
        params: dict[str, Any] = {
            "status": status,
            "limit": max(1, min(limit, 500)),
            "nested": "false",
        }
        if after:
            params["after"] = after
        data = self._get(f"{PAPER_TRADING_BASE_URL}/v2/orders", params)
        if not isinstance(data, list):
            raise AlpacaError("Alpaca returned an invalid orders response.")
        return [row for row in data if isinstance(row, dict)]
