from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

from core.errors import SkipCycle
from services.trading.engine import CycleResult, TradingEngine

logger = logging.getLogger(__name__)


def scheduled_time(controller: Any) -> datetime:
    raw = getattr(controller, "scheduledTime", None)
    if raw is None:
        return datetime.now(tz=UTC)
    try:
        milliseconds = float(raw)
    except (TypeError, ValueError):
        return datetime.now(tz=UTC)
    return datetime.fromtimestamp(milliseconds / 1000, tz=UTC)


async def run_scheduled_cycle(
    env: Any,
    controller: Any,
    *,
    engine: TradingEngine | None = None,
) -> CycleResult | None:
    """Cron entrypoint. Prechecks are enforced by the engine before run creation."""
    cron = getattr(controller, "cron", "*/30 * * * 2-6")
    scheduled_at = scheduled_time(controller)
    logger.info("Scheduled trading cycle invoked by cron %s", cron)
    trading_engine = engine or TradingEngine(env)
    try:
        result = await trading_engine.trigger(
            trigger_type="cron",
            scheduled_at=scheduled_at,
            enforce_interval=True,
        )
        logger.info("Scheduled cycle result: %s (%s)", result.status, result.run_id)
        return result
    except SkipCycle as exc:
        logger.info("Scheduled cycle skipped: %s", exc.reason)
        return None
    except Exception:
        logger.exception("Scheduled trading cycle failed")
        raise
