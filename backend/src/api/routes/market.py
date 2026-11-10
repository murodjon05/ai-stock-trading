from __future__ import annotations

from fastapi import APIRouter, Query, Request

from api.deps import get_alpaca
from core.errors import ValidationAppError
from core.validation import normalize_symbol
from models.domain import Quote
from services.alpaca.client import ALLOWED_TIMEFRAMES

router = APIRouter(prefix="/market", tags=["market"])


def _quote_dict(quote: Quote) -> dict:
    return {
        "symbol": quote.symbol,
        "price": float(quote.price),
        "bid": float(quote.bid),
        "ask": float(quote.ask),
        "open": float(quote.open),
        "high": float(quote.high),
        "low": float(quote.low),
        "close": float(quote.close),
        "previous_close": float(quote.previous_close),
        "change": round(float(quote.change), 4),
        "change_percentage": round(float(quote.change_percentage), 4),
        "volume": quote.volume,
        "timestamp": quote.timestamp.isoformat() if quote.timestamp else None,
    }


@router.get("/quotes")
async def quotes(
    request: Request,
    symbols: str = Query(min_length=1, max_length=300),
) -> dict:
    alpaca = get_alpaca(request)
    parsed = []
    for item in symbols.split(","):
        if item.strip():
            symbol = normalize_symbol(item)
            if symbol not in parsed:
                parsed.append(symbol)
    if not parsed or len(parsed) > 20:
        return {"quotes": []}
    data = alpaca.get_snapshots(parsed)
    return {
        "quotes": [_quote_dict(quote) for quote in data.values()],
        "requested": parsed,
        "missing": [symbol for symbol in parsed if symbol not in data],
    }


@router.get("/quote/{symbol}")
async def quote(request: Request, symbol: str) -> dict:
    alpaca = get_alpaca(request)
    data = alpaca.get_quote(normalize_symbol(symbol))
    return _quote_dict(data)


@router.get("/candles/{symbol}")
async def candles(
    request: Request,
    symbol: str,
    timeframe: str = Query(default="1Day"),
    limit: int = Query(default=300, ge=1, le=500),
    start: str | None = None,
    end: str | None = None,
) -> dict:
    normalized = normalize_symbol(symbol)
    if timeframe not in ALLOWED_TIMEFRAMES:
        raise ValidationAppError("Unsupported timeframe.")
    alpaca = get_alpaca(request)
    bars = alpaca.get_bars(
        normalized,
        timeframe=timeframe,
        start=start,
        end=end,
        limit=limit,
    )
    return {
        "symbol": normalized,
        "timeframe": timeframe,
        "bars": [bar.as_dict() for bar in bars],
    }
