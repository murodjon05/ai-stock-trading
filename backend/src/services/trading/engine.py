from __future__ import annotations

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

from core.clock import iso, parse_iso, utc_now
from core.errors import (
    AlpacaError,
    AppError,
    ConfigurationError,
    SkipCycle,
)
from core.serialization import decimal_str, decimal_value, json_dumps
from db.repositories import DuplicateRunError, Repositories
from models.config import LlmConfig, TradingConfig
from models.domain import Account, MarketClock
from services.alpaca.client import AlpacaPaperClient
from services.llm.client import OpenAICompatibleClient
from services.llm.config import LlmConfigService
from services.llm.prompts import build_messages
from services.market.context import MarketContextService
from services.risk.engine import RiskEngine, RiskOutcome
from services.trading.orders import PaperOrderService

ACTIVE_RUN_MAX_AGE = timedelta(minutes=20)


@dataclass(slots=True)
class CycleResult:
    status: str
    run_id: str
    message: str
    decision_count: int = 0
    order_count: int = 0


class TradingEngine:
    def __init__(
        self,
        env: Any,
        *,
        repositories: Repositories | None = None,
        alpaca: AlpacaPaperClient | None = None,
        llm_factory: Callable[[LlmConfig, str], Any] | None = None,
        now: Callable[[], datetime] | None = None,
    ):
        self.env = env
        self.repositories = repositories or Repositories(env.DB)
        self.alpaca = alpaca or AlpacaPaperClient(env)
        self.llm_factory = llm_factory or (
            lambda config, api_key: OpenAICompatibleClient(config, api_key)
        )
        self.now = now or utc_now
        self.market_service = MarketContextService(self.alpaca)
        self.llm_config_service = LlmConfigService(env, self.repositories)
        self.order_service = PaperOrderService(self.repositories, self.alpaca)

    async def trigger(
        self,
        *,
        trigger_type: str,
        scheduled_at: datetime,
        enforce_interval: bool,
        run_key: str | None = None,
    ) -> CycleResult:
        now = self.now().astimezone(UTC)
        config = await self._load_config()

        if not config.trading_enabled:
            await self._audit(
                "cycle_skipped",
                "Automated trading is paused; the scheduled cycle was skipped.",
                level="info",
                metadata={"trigger": trigger_type, "reason": "trading_paused"},
            )
            raise SkipCycle("Automated trading is paused.")

        await self._fail_stale_runs(now)

        active = await self.repositories.runs.active_since(iso(now - ACTIVE_RUN_MAX_AGE))
        if active is not None:
            await self._audit(
                "cycle_skipped",
                "A trading cycle is already running; duplicate execution was skipped.",
                level="warning",
                run_id=active.get("id"),
                metadata={"trigger": trigger_type, "reason": "active_run"},
            )
            raise SkipCycle("A trading cycle is already running.")

        try:
            clock = self.alpaca.get_clock()
        except AlpacaError as exc:
            await self._audit(
                "cycle_skipped",
                "The Alpaca market clock could not be retrieved; cycle skipped.",
                level="error",
                metadata={"trigger": trigger_type, "reason": "market_clock_failed"},
            )
            raise SkipCycle("The Alpaca market clock is unavailable.") from exc

        if not clock.is_open:
            await self._audit(
                "cycle_skipped",
                "The US market is closed; no trading cycle was started.",
                level="info",
                metadata={
                    "trigger": trigger_type,
                    "reason": "market_closed",
                    "next_open": iso(clock.next_open) if clock.next_open else None,
                },
            )
            raise SkipCycle("The US market is closed.")

        if enforce_interval:
            latest = await self.repositories.runs.latest_started()
            if latest is not None:
                latest_scheduled = parse_iso(latest.get("scheduled_at")) or parse_iso(
                    latest.get("started_at")
                )
                if latest_scheduled is not None:
                    elapsed = scheduled_at.astimezone(UTC) - latest_scheduled
                    if elapsed < timedelta(hours=config.decision_interval_hours):
                        await self._audit(
                            "cycle_skipped",
                            "The configured decision interval has not elapsed.",
                            level="info",
                            metadata={
                                "trigger": trigger_type,
                                "reason": "interval_not_elapsed",
                                "interval_hours": config.decision_interval_hours,
                            },
                        )
                        raise SkipCycle("The decision interval has not elapsed.")

        run_id = str(uuid.uuid4())
        if run_key is None:
            if trigger_type == "cron":
                interval_seconds = max(1, config.decision_interval_hours * 3600)
                bucket = int(scheduled_at.timestamp()) // interval_seconds
                run_key = f"cron-{bucket}"
            else:
                run_key = f"manual-{int(now.timestamp())}-{run_id.replace('-', '')[:8]}"
        started_at = iso(now)
        try:
            await self.repositories.runs.create(
                {
                    "id": run_id,
                    "run_key": run_key,
                    "trigger_type": trigger_type,
                    "scheduled_at": iso(scheduled_at),
                    "started_at": started_at,
                    "market_status": "open",
                    "created_at": started_at,
                }
            )
        except DuplicateRunError as exc:
            await self._audit(
                "cycle_skipped",
                "A duplicate run key was detected; the run was not started.",
                level="warning",
                metadata={"trigger": trigger_type, "reason": "duplicate_run"},
            )
            raise SkipCycle("A duplicate trading cycle was already recorded.") from exc

        try:
            return await self._execute(run_id, config, clock)
        except SkipCycle as exc:
            await self.repositories.runs.skip(
                run_id, completed_at=iso(self.now()), reason=exc.reason
            )
            await self.repositories.trading_config.mark_cycle(iso(self.now()))
            await self._audit(
                "cycle_skipped",
                f"Trading cycle skipped: {exc.reason}",
                level="info",
                run_id=run_id,
                metadata={"trigger": trigger_type},
            )
            return CycleResult(status="skipped", run_id=run_id, message=exc.reason)
        except AppError as exc:
            await self.repositories.runs.fail(
                run_id,
                completed_at=iso(self.now()),
                error_message=exc.message,
            )
            await self.repositories.trading_config.mark_cycle(iso(self.now()))
            await self._audit(
                "cycle_failed",
                exc.message,
                level="error",
                run_id=run_id,
                metadata={"trigger": trigger_type, "code": exc.code},
            )
            raise
        except Exception as exc:
            message = "The trading cycle failed unexpectedly."
            await self.repositories.runs.fail(
                run_id,
                completed_at=iso(self.now()),
                error_message=message,
            )
            await self.repositories.trading_config.mark_cycle(iso(self.now()))
            await self._audit(
                "cycle_failed",
                message,
                level="error",
                run_id=run_id,
                metadata={"trigger": trigger_type, "error_type": type(exc).__name__},
            )
            raise ConfigurationError(message) from exc

    async def _execute(
        self,
        run_id: str,
        config: TradingConfig,
        initial_clock: MarketClock,
    ) -> CycleResult:
        now = self.now().astimezone(UTC)
        await self.order_service.reconcile_open_orders(limit=50)
        account = self.alpaca.verify_paper_account()
        if account.equity <= 0:
            raise ConfigurationError("The Alpaca account equity is unavailable.")

        positions = self.alpaca.get_positions()
        clock = self.alpaca.get_clock()
        if not clock.is_open:
            raise SkipCycle("The US market closed before analysis began.")

        context = self.market_service.build(config, positions, clock)

        llm_config = await self.llm_config_service.load_active()
        api_key = self.llm_config_service.api_key(llm_config)
        await self.repositories.runs.set_model_snapshot(run_id, json_dumps(llm_config.snapshot()))

        portfolio_context = self._portfolio_context(account, positions, config)
        prompt_context = {
            "as_of": iso(now),
            "trading_policy": config.policy_for_prompt(),
            "account": portfolio_context["account"],
            "positions": portfolio_context["positions"],
            "market": context.compact_dict(),
            "data_quality": {
                "missing_data": context.failures,
                "instruction": "Use HOLD when evidence is insufficient.",
            },
        }
        messages = build_messages(prompt_context)

        client = self.llm_factory(llm_config, api_key)
        analysis, _completion = client.complete_json(messages)

        outcomes = await self._risk_and_outcomes(
            config=config,
            account=account,
            positions=positions,
            context=context,
            analysis=analysis,
            clock=clock,
        )

        current_config = await self._load_config()
        if not current_config.trading_enabled:
            for outcome in outcomes:
                if outcome.risk_status == "approved":
                    outcome.risk_status = "rejected"
                    outcome.risk_reason = "Automated trading was paused before order submission."
            await self._audit(
                "kill_switch_activated",
                "Trading was paused while a cycle was running; no orders were submitted.",
                level="critical",
                run_id=run_id,
            )

        decision_records = await self._persist_decisions(
            run_id=run_id,
            outcomes=outcomes,
            context=context,
            config=config,
            llm_config=llm_config,
            now=now,
        )
        await self.repositories.audit.log(
            created_at=iso(self.now()),
            event_type="ai_decision_recorded",
            message=f"Recorded {len(decision_records)} AI decisions.",
            run_id=run_id,
            metadata_json=json_dumps(
                {
                    "buys": sum(1 for d in analysis.decisions if d.action == "BUY"),
                    "sells": sum(1 for d in analysis.decisions if d.action == "SELL"),
                    "holds": sum(1 for d in analysis.decisions if d.action == "HOLD"),
                }
            ),
        )

        orders_submitted = 0
        order_warnings: list[str] = []
        if current_config.trading_enabled:
            position_map = {position.symbol: position for position in positions}
            for index, outcome in enumerate(outcomes):
                if outcome.risk_status != "approved":
                    continue
                decision_id = decision_records.get(outcome.decision.symbol)
                if not decision_id:
                    continue
                order = await self.order_service.submit(
                    run_id=run_id,
                    index=index,
                    decision_id=decision_id,
                    outcome=outcome,
                    position=position_map.get(outcome.decision.symbol),
                )
                if order is not None:
                    orders_submitted += 1
                    if str(order.get("status")) in {
                        "submit_failed",
                        "rejected",
                        "submission_uncertain",
                    }:
                        order_warnings.append(outcome.decision.symbol)

        snapshot_warning = await self._save_snapshots(
            run_id=run_id,
            config=config,
            context=context,
            fallback_account=account,
            fallback_positions=positions,
        )
        warnings = []
        if order_warnings:
            warnings.append("Some proposed orders failed at Alpaca; review the order history.")
        if snapshot_warning:
            warnings.append(snapshot_warning)

        completed_at = iso(self.now())
        await self.repositories.runs.complete(
            run_id,
            completed_at=completed_at,
            market_status="open",
            symbols_analyzed=json_dumps(list(context.symbols.keys())),
            market_assessment=analysis.market_assessment,
            portfolio_assessment=analysis.portfolio_assessment,
            model_config_snapshot=json_dumps(llm_config.snapshot()),
            context_snapshot=json_dumps(context.compact_dict()),
            error_message=" ".join(warnings) if warnings else None,
        )
        await self.repositories.trading_config.mark_cycle(completed_at)
        await self._audit(
            "cycle_completed",
            "Trading cycle completed.",
            level="info",
            run_id=run_id,
            metadata={
                "decisions": len(analysis.decisions),
                "orders": orders_submitted,
                "warnings": warnings,
                "model": llm_config.display_name,
            },
        )
        return CycleResult(
            status="completed",
            run_id=run_id,
            message="Trading cycle completed.",
            decision_count=len(analysis.decisions),
            order_count=orders_submitted,
        )

    async def _risk_and_outcomes(
        self,
        *,
        config: TradingConfig,
        account: Account,
        positions: list[Any],
        context: Any,
        analysis: Any,
        clock: MarketClock,
    ) -> list[RiskOutcome]:
        duplicate_cutoff = self.now().astimezone(UTC) - timedelta(
            minutes=config.duplicate_order_window_minutes
        )
        recent_orders = (
            await self.repositories.orders.recent(iso(duplicate_cutoff))
            if config.duplicate_order_window_minutes > 0
            else []
        )
        peak_raw = await self.repositories.portfolio.peak_equity()
        peak_equity = decimal_value(peak_raw)
        quotes = {symbol: data.quote.price for symbol, data in context.symbols.items()}
        risk_engine = RiskEngine(
            config,
            account,
            positions,
            quotes,
            market_open=clock.is_open,
            peak_equity=peak_equity,
            recent_orders=recent_orders,
        )
        outcomes = risk_engine.evaluate(analysis)
        return outcomes

    async def _persist_decisions(
        self,
        *,
        run_id: str,
        outcomes: list[RiskOutcome],
        context: Any,
        config: TradingConfig,
        llm_config: LlmConfig,
        now: datetime,
    ) -> dict[str, str]:
        decision_ids: dict[str, str] = {}
        for outcome in outcomes:
            decision_id = f"dec_{uuid.uuid4().hex}"
            decision_ids[outcome.decision.symbol] = decision_id
            record = {
                "id": decision_id,
                "run_id": run_id,
                "symbol": outcome.decision.symbol,
                "action": outcome.decision.action,
                "proposed_notional": decimal_str(outcome.decision.notional_usd),
                "confidence": float(outcome.decision.confidence),
                "summary": outcome.decision.summary,
                "bullish_factors": json_dumps(outcome.decision.bullish_factors),
                "bearish_factors": json_dumps(outcome.decision.bearish_factors),
                "risks": json_dumps(outcome.decision.risks),
                "market_evidence": json_dumps(
                    {
                        "market": MarketContextService.evidence_for(
                            context, outcome.decision.symbol
                        ),
                        "risk_limits": {
                            "max_position_percentage": str(config.max_position_percentage),
                            "max_portfolio_exposure": str(config.max_portfolio_exposure),
                            "max_order_notional_usd": str(config.max_order_notional_usd),
                            "min_cash_reserve_percentage": str(config.min_cash_reserve_percentage),
                            "short_selling_allowed": False,
                            "independent_risk_check": outcome.risk_status,
                        },
                    }
                ),
                "risk_status": outcome.risk_status,
                "risk_reason": outcome.risk_reason,
                "provider_id": llm_config.provider_id,
                "model_id": llm_config.model_id,
                "model_display_name": llm_config.display_name,
                "created_at": iso(now),
            }
            await self.repositories.decisions.create(record)
        return decision_ids

    async def _save_snapshots(
        self,
        *,
        run_id: str,
        config: TradingConfig,
        context: Any,
        fallback_account: Account,
        fallback_positions: list[Any],
    ) -> str | None:
        warning: str | None = None
        try:
            account = self.alpaca.verify_paper_account()
            positions = self.alpaca.get_positions()
        except AlpacaError:
            account = fallback_account
            positions = fallback_positions
            warning = "Portfolio snapshot used pre-trade account data."

        daily_pl = account.equity - account.last_equity
        total_pl = account.equity - config.initial_equity_usd
        daily_return = daily_pl / account.last_equity if account.last_equity > 0 else Decimal("0")
        total_return = (
            total_pl / config.initial_equity_usd if config.initial_equity_usd > 0 else Decimal("0")
        )
        spy_price = context.benchmark.price if context.benchmark else None
        captured_at = iso(self.now())
        await self.repositories.portfolio.create(
            {
                "run_id": run_id,
                "captured_at": captured_at,
                "total_equity": decimal_str(account.equity),
                "cash": decimal_str(account.cash),
                "buying_power": decimal_str(account.buying_power),
                "invested_value": decimal_str(account.long_market_value),
                "daily_pl": decimal_str(daily_pl),
                "total_pl": decimal_str(total_pl),
                "daily_return": decimal_str(daily_return, "0.000001"),
                "total_return": decimal_str(total_return, "0.000001"),
                "spy_price": decimal_str(spy_price) if spy_price is not None else None,
                "created_at": captured_at,
            }
        )
        records: list[dict[str, Any]] = []
        for position in positions:
            allocation = (
                position.market_value / account.equity if account.equity > 0 else Decimal("0")
            )
            records.append(
                {
                    "run_id": run_id,
                    "captured_at": captured_at,
                    "symbol": position.symbol,
                    "quantity": decimal_str(position.quantity, "0.000001"),
                    "average_entry_price": decimal_str(position.average_entry_price),
                    "current_price": decimal_str(position.current_price),
                    "market_value": decimal_str(position.market_value),
                    "unrealized_pl": decimal_str(position.unrealized_pl),
                    "unrealized_pl_percentage": decimal_str(
                        position.unrealized_pl_percentage, "0.000001"
                    ),
                    "allocation_percentage": decimal_str(allocation, "0.000001"),
                    "created_at": captured_at,
                }
            )
        await self.repositories.positions.create_many(records)
        return warning

    def _portfolio_context(
        self,
        account: Account,
        positions: list[Any],
        config: TradingConfig,
    ) -> dict[str, Any]:
        allocation_divisor = account.equity if account.equity > 0 else Decimal("1")
        return {
            "account": {
                "equity": float(account.equity),
                "cash": float(account.cash),
                "buying_power": float(account.buying_power),
                "long_market_value": float(account.long_market_value),
                "daily_pl": float(account.daily_pl),
                "daily_return_percentage": round(float(account.daily_return) * 100, 4),
                "portfolio_value": float(account.portfolio_value),
                "currency": account.currency,
            },
            "positions": [
                {
                    "symbol": position.symbol,
                    "quantity": float(position.quantity),
                    "average_entry_price": float(position.average_entry_price),
                    "current_price": float(position.current_price),
                    "market_value": float(position.market_value),
                    "unrealized_pl": float(position.unrealized_pl),
                    "allocation_percentage": round(
                        float(position.market_value / allocation_divisor) * 100, 4
                    ),
                }
                for position in positions
            ],
            "objective": {
                "initial_equity_usd": float(config.initial_equity_usd),
                "target_equity_usd": float(config.target_equity_usd),
                "target_period_days": config.target_period_days,
                "note": "The target is a milestone, never permission to take excessive risk.",
            },
        }

    async def _load_config(self) -> TradingConfig:
        row = await self.repositories.trading_config.get_row()
        if not row:
            raise ConfigurationError("Trading configuration is missing from D1.")
        try:
            return TradingConfig.from_row(row)
        except Exception as exc:
            raise ConfigurationError("The trading configuration in D1 is invalid.") from exc

    async def _fail_stale_runs(self, now: datetime) -> None:
        for run in await self.repositories.runs.running():
            started = parse_iso(run.get("started_at"))
            if started is not None and now - started > ACTIVE_RUN_MAX_AGE:
                await self.repositories.runs.fail(
                    str(run["id"]),
                    completed_at=iso(now),
                    error_message=(
                        "Run exceeded the maximum execution window and was marked stale."
                    ),
                )
                await self._audit(
                    "stale_run_failed",
                    "A stale running cycle was marked failed.",
                    level="warning",
                    run_id=str(run["id"]),
                )

    async def _audit(
        self,
        event_type: str,
        message: str,
        *,
        level: str = "info",
        run_id: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        await self.repositories.audit.log(
            created_at=iso(self.now()),
            event_type=event_type,
            message=message,
            level=level,
            run_id=run_id,
            metadata_json=json_dumps(metadata or {}),
        )
