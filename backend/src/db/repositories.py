from __future__ import annotations

from typing import Any

from core.serialization import decimal_value
from db.database import Database, is_unique_violation


class DuplicateRunError(Exception):
    pass


class DuplicateOrderError(Exception):
    pass


class LlmConfigRepository:
    def __init__(self, db: Database):
        self.db = db

    async def get_active_row(self) -> dict[str, Any] | None:
        return await self.db.fetch_one(
            "SELECT * FROM llm_config WHERE id = 1 AND is_active = 1 LIMIT 1"
        )

    async def get_row(self) -> dict[str, Any] | None:
        return await self.db.fetch_one("SELECT * FROM llm_config WHERE id = 1 LIMIT 1")


class TradingConfigRepository:
    def __init__(self, db: Database):
        self.db = db

    async def get_row(self) -> dict[str, Any] | None:
        return await self.db.fetch_one("SELECT * FROM trading_config WHERE id = 1 LIMIT 1")

    async def set_trading_enabled(self, enabled: bool, updated_at: str) -> None:
        await self.db.execute(
            """
            UPDATE trading_config
            SET trading_enabled = ?, updated_at = ?
            WHERE id = 1
            """,
            (1 if enabled else 0, updated_at),
        )

    async def mark_cycle(self, completed_at: str) -> None:
        await self.db.execute(
            "UPDATE trading_config SET last_cycle_at = ?, updated_at = ? WHERE id = 1",
            (completed_at, completed_at),
        )


class DecisionRunRepository:
    def __init__(self, db: Database):
        self.db = db

    async def create(self, record: dict[str, Any]) -> None:
        try:
            await self.db.execute(
                """
                INSERT INTO decision_runs (
                    id, run_key, trigger_type, scheduled_at, started_at, status,
                    market_status, symbols_analyzed, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record["id"],
                    record["run_key"],
                    record["trigger_type"],
                    record["scheduled_at"],
                    record["started_at"],
                    record.get("status", "running"),
                    record.get("market_status"),
                    record.get("symbols_analyzed", "[]"),
                    record["created_at"],
                ),
            )
        except Exception as exc:
            if is_unique_violation(exc):
                raise DuplicateRunError("A run with this key already exists.") from exc
            raise

    async def set_model_snapshot(self, run_id: str, snapshot: str) -> None:
        await self.db.execute(
            "UPDATE decision_runs SET model_config_snapshot = ? WHERE id = ?",
            (snapshot, run_id),
        )

    async def get(self, run_id: str) -> dict[str, Any] | None:
        return await self.db.fetch_one(
            "SELECT * FROM decision_runs WHERE id = ? LIMIT 1", (run_id,)
        )

    async def get_by_run_key(self, run_key: str) -> dict[str, Any] | None:
        return await self.db.fetch_one(
            "SELECT * FROM decision_runs WHERE run_key = ? LIMIT 1", (run_key,)
        )

    async def active_since(self, cutoff: str) -> dict[str, Any] | None:
        return await self.db.fetch_one(
            """
            SELECT * FROM decision_runs
            WHERE status = 'running' AND started_at >= ?
            ORDER BY started_at DESC
            LIMIT 1
            """,
            (cutoff,),
        )

    async def running(self) -> list[dict[str, Any]]:
        return await self.db.fetch_all(
            "SELECT * FROM decision_runs WHERE status = 'running' ORDER BY started_at ASC"
        )

    async def latest_started(self) -> dict[str, Any] | None:
        return await self.db.fetch_one(
            """
            SELECT * FROM decision_runs
            WHERE status IN ('running', 'completed', 'failed')
            ORDER BY started_at DESC
            LIMIT 1
            """
        )

    async def last_successful(self) -> dict[str, Any] | None:
        return await self.db.fetch_one(
            """
            SELECT * FROM decision_runs
            WHERE status = 'completed'
            ORDER BY completed_at DESC
            LIMIT 1
            """
        )

    async def last_failed(self) -> dict[str, Any] | None:
        return await self.db.fetch_one(
            """
            SELECT * FROM decision_runs
            WHERE status = 'failed'
            ORDER BY completed_at DESC
            LIMIT 1
            """
        )

    async def has_any(self) -> bool:
        row = await self.db.fetch_one("SELECT 1 AS present FROM decision_runs LIMIT 1")
        return row is not None

    async def complete(
        self,
        run_id: str,
        *,
        completed_at: str,
        market_status: str,
        symbols_analyzed: str,
        market_assessment: str | None,
        portfolio_assessment: str | None,
        model_config_snapshot: str | None,
        context_snapshot: str | None,
        error_message: str | None = None,
    ) -> None:
        await self.db.execute(
            """
            UPDATE decision_runs SET
                completed_at = ?, status = 'completed', market_status = ?,
                symbols_analyzed = ?, market_assessment = ?,
                portfolio_assessment = ?, model_config_snapshot = ?,
                context_snapshot = ?, error_message = ?
            WHERE id = ?
            """,
            (
                completed_at,
                market_status,
                symbols_analyzed,
                market_assessment,
                portfolio_assessment,
                model_config_snapshot,
                context_snapshot,
                error_message,
                run_id,
            ),
        )

    async def fail(
        self,
        run_id: str,
        *,
        completed_at: str,
        error_message: str,
        market_status: str | None = None,
        model_config_snapshot: str | None = None,
        context_snapshot: str | None = None,
    ) -> None:
        await self.db.execute(
            """
            UPDATE decision_runs SET
                completed_at = ?, status = 'failed', error_message = ?,
                market_status = COALESCE(?, market_status),
                model_config_snapshot = COALESCE(?, model_config_snapshot),
                context_snapshot = COALESCE(?, context_snapshot)
            WHERE id = ?
            """,
            (
                completed_at,
                error_message,
                market_status,
                model_config_snapshot,
                context_snapshot,
                run_id,
            ),
        )

    async def skip(self, run_id: str, *, completed_at: str, reason: str) -> None:
        await self.db.execute(
            """
            UPDATE decision_runs
            SET completed_at = ?, status = 'skipped', error_message = ?
            WHERE id = ?
            """,
            (completed_at, reason, run_id),
        )

    async def list(
        self,
        *,
        limit: int = 50,
        offset: int = 0,
        status: str | None = None,
    ) -> list[dict[str, Any]]:
        if status:
            return await self.db.fetch_all(
                """
                SELECT * FROM decision_runs
                WHERE status = ?
                ORDER BY started_at DESC
                LIMIT ? OFFSET ?
                """,
                (status, limit, offset),
            )
        return await self.db.fetch_all(
            """
            SELECT * FROM decision_runs
            ORDER BY started_at DESC
            LIMIT ? OFFSET ?
            """,
            (limit, offset),
        )


class AiDecisionRepository:
    def __init__(self, db: Database):
        self.db = db

    async def create(self, record: dict[str, Any]) -> None:
        await self.db.execute(
            """
            INSERT INTO ai_decisions (
                id, run_id, symbol, action, proposed_notional, confidence, summary,
                bullish_factors, bearish_factors, risks, market_evidence,
                risk_status, risk_reason, provider_id, model_id, model_display_name,
                created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record["id"],
                record["run_id"],
                record["symbol"],
                record["action"],
                record["proposed_notional"],
                record["confidence"],
                record["summary"],
                record["bullish_factors"],
                record["bearish_factors"],
                record["risks"],
                record["market_evidence"],
                record["risk_status"],
                record.get("risk_reason"),
                record["provider_id"],
                record["model_id"],
                record["model_display_name"],
                record["created_at"],
            ),
        )

    async def get(self, decision_id: str) -> dict[str, Any] | None:
        return await self.db.fetch_one(
            "SELECT * FROM ai_decisions WHERE id = ? LIMIT 1", (decision_id,)
        )

    async def list_by_run(self, run_id: str) -> list[dict[str, Any]]:
        return await self.db.fetch_all(
            "SELECT * FROM ai_decisions WHERE run_id = ? ORDER BY created_at ASC, symbol ASC",
            (run_id,),
        )

    async def list_by_run_ids(self, run_ids: list[str]) -> list[dict[str, Any]]:
        if not run_ids:
            return []
        placeholders = ", ".join("?" for _ in run_ids)
        return await self.db.fetch_all(
            f"""
            SELECT * FROM ai_decisions
            WHERE run_id IN ({placeholders})
            ORDER BY created_at ASC, symbol ASC
            """,
            tuple(run_ids),
        )

    async def list(
        self,
        *,
        limit: int = 100,
        offset: int = 0,
        symbol: str | None = None,
        action: str | None = None,
        run_id: str | None = None,
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if symbol:
            clauses.append("symbol = ?")
            params.append(symbol)
        if action:
            clauses.append("action = ?")
            params.append(action)
        if run_id:
            clauses.append("run_id = ?")
            params.append(run_id)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.extend([limit, offset])
        return await self.db.fetch_all(
            f"""
            SELECT * FROM ai_decisions
            {where}
            ORDER BY created_at DESC
            LIMIT ? OFFSET ?
            """,
            tuple(params),
        )


class OrderRepository:
    def __init__(self, db: Database):
        self.db = db

    async def create(self, record: dict[str, Any]) -> None:
        try:
            await self.db.execute(
                """
                INSERT INTO orders (
                    id, alpaca_order_id, client_order_id, run_id, ai_decision_id,
                    symbol, side, quantity, notional, order_type, status,
                    filled_avg_price, filled_quantity, cost_basis_price,
                    realized_pl, realized_pl_pct, submitted_at, filled_at,
                    error_message, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record["id"],
                    record.get("alpaca_order_id"),
                    record["client_order_id"],
                    record["run_id"],
                    record.get("ai_decision_id"),
                    record["symbol"],
                    record["side"],
                    record["quantity"],
                    record["notional"],
                    record.get("order_type", "market"),
                    record.get("status", "pending_submit"),
                    record.get("filled_avg_price"),
                    record.get("filled_quantity"),
                    record.get("cost_basis_price"),
                    record.get("realized_pl"),
                    record.get("realized_pl_pct"),
                    record.get("submitted_at"),
                    record.get("filled_at"),
                    record.get("error_message"),
                    record["created_at"],
                    record["updated_at"],
                ),
            )
        except Exception as exc:
            if is_unique_violation(exc):
                raise DuplicateOrderError(
                    "An order with this client_order_id already exists."
                ) from exc
            raise

    async def get(self, order_id: str) -> dict[str, Any] | None:
        return await self.db.fetch_one("SELECT * FROM orders WHERE id = ? LIMIT 1", (order_id,))

    async def get_by_client_id(self, client_order_id: str) -> dict[str, Any] | None:
        return await self.db.fetch_one(
            "SELECT * FROM orders WHERE client_order_id = ? LIMIT 1",
            (client_order_id,),
        )

    async def update_submission(
        self,
        client_order_id: str,
        *,
        status: str,
        alpaca_order_id: str | None,
        submitted_at: str | None,
        updated_at: str,
        error_message: str | None = None,
        filled_avg_price: str | None = None,
        filled_quantity: str | None = None,
        filled_at: str | None = None,
    ) -> None:
        await self.db.execute(
            """
            UPDATE orders SET
                status = ?, alpaca_order_id = COALESCE(?, alpaca_order_id),
                submitted_at = COALESCE(?, submitted_at), updated_at = ?,
                error_message = ?,
                filled_avg_price = COALESCE(?, filled_avg_price),
                filled_quantity = COALESCE(?, filled_quantity),
                filled_at = COALESCE(?, filled_at)
            WHERE client_order_id = ?
            """,
            (
                status,
                alpaca_order_id,
                submitted_at,
                updated_at,
                error_message,
                filled_avg_price,
                filled_quantity,
                filled_at,
                client_order_id,
            ),
        )

    async def update_from_alpaca(
        self,
        order: dict[str, Any],
        *,
        realized_pl: str | None = None,
        realized_pl_pct: str | None = None,
        updated_at: str | None = None,
    ) -> None:
        await self.db.execute(
            """
            UPDATE orders SET
                alpaca_order_id = COALESCE(?, alpaca_order_id),
                status = ?, filled_avg_price = ?, filled_quantity = ?,
                filled_at = ?, realized_pl = COALESCE(?, realized_pl),
                realized_pl_pct = COALESCE(?, realized_pl_pct), updated_at = ?
            WHERE client_order_id = ?
            """,
            (
                order.get("id"),
                order.get("status", "unknown"),
                order.get("filled_avg_price"),
                order.get("filled_qty"),
                order.get("filled_at"),
                realized_pl,
                realized_pl_pct,
                updated_at
                or order.get("updated_at")
                or order.get("created_at")
                or order.get("submitted_at"),
                order.get("client_order_id"),
            ),
        )

    async def list_by_run(self, run_id: str) -> list[dict[str, Any]]:
        return await self.db.fetch_all(
            "SELECT * FROM orders WHERE run_id = ? ORDER BY created_at ASC",
            (run_id,),
        )

    async def list_by_run_ids(self, run_ids: list[str]) -> list[dict[str, Any]]:
        if not run_ids:
            return []
        placeholders = ", ".join("?" for _ in run_ids)
        return await self.db.fetch_all(
            f"""
            SELECT * FROM orders
            WHERE run_id IN ({placeholders})
            ORDER BY created_at DESC
            """,
            tuple(run_ids),
        )

    async def list(
        self,
        *,
        limit: int = 200,
        offset: int = 0,
        symbol: str | None = None,
        side: str | None = None,
        status: str | None = None,
        start: str | None = None,
        end: str | None = None,
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if symbol:
            clauses.append("symbol = ?")
            params.append(symbol)
        if side:
            clauses.append("side = ?")
            params.append(side)
        if status:
            clauses.append("status = ?")
            params.append(status)
        if start:
            clauses.append("created_at >= ?")
            params.append(start)
        if end:
            clauses.append("created_at <= ?")
            params.append(end)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.extend([limit, offset])
        return await self.db.fetch_all(
            f"""
            SELECT * FROM orders
            {where}
            ORDER BY created_at DESC
            LIMIT ? OFFSET ?
            """,
            tuple(params),
        )

    async def recent(self, since: str) -> list[dict[str, Any]]:
        return await self.db.fetch_all(
            """
            SELECT * FROM orders
            WHERE created_at >= ?
            ORDER BY created_at DESC
            """,
            (since,),
        )

    async def open_for_reconcile(self, limit: int = 50) -> list[dict[str, Any]]:
        return await self.db.fetch_all(
            """
            SELECT * FROM orders
            WHERE status IN (
                'pending_submit', 'new', 'accepted', 'pending_new',
                'partially_filled', 'accepted_for_bidding', 'held',
                'submission_uncertain'
            )
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (limit,),
        )


class PortfolioSnapshotRepository:
    def __init__(self, db: Database):
        self.db = db

    async def create(self, record: dict[str, Any]) -> None:
        await self.db.execute(
            """
            INSERT INTO portfolio_snapshots (
                run_id, captured_at, total_equity, cash, buying_power,
                invested_value, daily_pl, total_pl, daily_return, total_return,
                spy_price, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record.get("run_id"),
                record["captured_at"],
                record["total_equity"],
                record["cash"],
                record["buying_power"],
                record["invested_value"],
                record["daily_pl"],
                record["total_pl"],
                record["daily_return"],
                record["total_return"],
                record.get("spy_price"),
                record["created_at"],
            ),
        )

    async def latest(self) -> dict[str, Any] | None:
        return await self.db.fetch_one(
            "SELECT * FROM portfolio_snapshots ORDER BY captured_at DESC LIMIT 1"
        )

    async def list_since(self, cutoff: str | None, limit: int = 3000) -> list[dict[str, Any]]:
        if cutoff:
            rows = await self.db.fetch_all(
                """
                SELECT * FROM portfolio_snapshots
                WHERE captured_at >= ?
                ORDER BY captured_at ASC
                LIMIT ?
                """,
                (cutoff, limit),
            )
        else:
            rows = await self.db.fetch_all(
                """
                SELECT * FROM portfolio_snapshots
                ORDER BY captured_at ASC
                LIMIT ?
                """,
                (limit,),
            )
        return rows

    async def peak_equity(self) -> str | None:
        rows = await self.db.fetch_all(
            "SELECT total_equity FROM portfolio_snapshots ORDER BY captured_at ASC"
        )
        if not rows:
            return "0"
        peak = max(decimal_value(row.get("total_equity")) for row in rows)
        return format(peak, "f")

    async def count(self) -> int:
        value = await self.db.scalar("SELECT COUNT(*) AS count FROM portfolio_snapshots")
        return int(value or 0)


class PositionSnapshotRepository:
    def __init__(self, db: Database):
        self.db = db

    async def create_many(self, records: list[dict[str, Any]]) -> None:
        for record in records:
            await self.db.execute(
                """
                INSERT INTO positions_snapshots (
                    run_id, captured_at, symbol, quantity, average_entry_price,
                    current_price, market_value, unrealized_pl,
                    unrealized_pl_percentage, allocation_percentage, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record.get("run_id"),
                    record["captured_at"],
                    record["symbol"],
                    record["quantity"],
                    record["average_entry_price"],
                    record["current_price"],
                    record["market_value"],
                    record["unrealized_pl"],
                    record["unrealized_pl_percentage"],
                    record["allocation_percentage"],
                    record["created_at"],
                ),
            )

    async def list_by_run(self, run_id: str) -> list[dict[str, Any]]:
        return await self.db.fetch_all(
            "SELECT * FROM positions_snapshots WHERE run_id = ? ORDER BY symbol ASC",
            (run_id,),
        )


class AuditLogRepository:
    def __init__(self, db: Database):
        self.db = db

    async def log(
        self,
        *,
        created_at: str,
        event_type: str,
        message: str,
        level: str = "info",
        run_id: str | None = None,
        metadata_json: str = "{}",
    ) -> None:
        await self.db.execute(
            """
            INSERT INTO audit_logs (
                created_at, level, event_type, message, metadata_json, run_id
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            (created_at, level, event_type, message, metadata_json, run_id),
        )

    async def list(self, *, limit: int = 100, offset: int = 0) -> list[dict[str, Any]]:
        return await self.db.fetch_all(
            "SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ? OFFSET ?",
            (limit, offset),
        )


class Repositories:
    def __init__(self, binding: Any):
        self.database = Database(binding)
        self.llm_config = LlmConfigRepository(self.database)
        self.trading_config = TradingConfigRepository(self.database)
        self.runs = DecisionRunRepository(self.database)
        self.decisions = AiDecisionRepository(self.database)
        self.orders = OrderRepository(self.database)
        self.portfolio = PortfolioSnapshotRepository(self.database)
        self.positions = PositionSnapshotRepository(self.database)
        self.audit = AuditLogRepository(self.database)
