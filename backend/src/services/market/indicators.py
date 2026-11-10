from __future__ import annotations

from decimal import Decimal, InvalidOperation

from models.domain import Candle


def _safe_div(numerator: Decimal, denominator: Decimal) -> Decimal | None:
    if denominator == 0:
        return None
    try:
        return numerator / denominator
    except (InvalidOperation, ZeroDivisionError):
        return None


def simple_moving_average(candles: list[Candle], period: int) -> Decimal | None:
    if len(candles) < period:
        return None
    closes = [candle.close for candle in candles[-period:] if candle.close > 0]
    if len(closes) < period:
        return None
    return sum(closes, Decimal("0")) / Decimal(period)


def percentage_return(candles: list[Candle], periods: int) -> Decimal | None:
    if len(candles) <= periods:
        return None
    latest = candles[-1].close
    earlier = candles[-(periods + 1)].close
    if earlier <= 0:
        return None
    return ((latest - earlier) / earlier) * Decimal("100")


def rsi(candles: list[Candle], period: int = 14) -> Decimal | None:
    if len(candles) <= period:
        return None
    changes: list[Decimal] = []
    for previous, current in zip(candles[-(period + 1) : -1], candles[-period:], strict=True):
        changes.append(current.close - previous.close)
    gains = sum((change for change in changes if change > 0), Decimal("0"))
    losses = sum((-change for change in changes if change < 0), Decimal("0"))
    average_gain = gains / Decimal(period)
    average_loss = losses / Decimal(period)
    if average_loss == 0:
        return Decimal("100")
    relative_strength = _safe_div(average_gain, average_loss)
    if relative_strength is None:
        return None
    return Decimal("100") - (Decimal("100") / (Decimal("1") + relative_strength))


def average_volume(candles: list[Candle], period: int = 20) -> int | None:
    if not candles:
        return None
    sample = candles[-period:]
    volumes = [candle.volume for candle in sample if candle.volume > 0]
    if not volumes:
        return None
    return int(sum(volumes) / len(volumes))


def relative_volume(candles: list[Candle], period: int = 20) -> Decimal | None:
    if not candles or candles[-1].volume <= 0:
        return None
    average = average_volume(candles, period)
    if not average:
        return None
    return Decimal(candles[-1].volume) / Decimal(average)
