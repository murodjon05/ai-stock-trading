from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Any

from core.clock import iso_now
from core.errors import AlpacaError, AlpacaOrderUncertainError
from core.serialization import decimal_str, decimal_value, json_dumps
from db.repositories import DuplicateOrderError, Repositories
from models.domain import Position
from services.alpaca.client import AlpacaPaperClient
from services.risk.engine import RiskOutcome

TERMINAL_FAILURE_STATUSES = {"rejected", "canceled", "expired", "submit_failed"}


def build_client_order_id(run_id: str, index: int, symbol: str, side: str) -> str:
    compact_run = run_id.replace("-", "")[:16]
    return f"ai-{compact_run}-{index:02d}-{symbol[:10]}-{side}"


class PaperOrderService:
    def __init__(self, repositories: Repositories, alpaca: AlpacaPaperClient):
        self.repositories = repositories
        self.alpaca = alpaca

    async def submit(
        self,
        *,
        run_id: str,
        index: int,
        decision_id: str,
        outcome: RiskOutcome,
        position: Position | None,
    ) -> dict[str, Any] | None:
        if outcome.risk_status != "approved" or not outcome.order_side:
            return None
        if outcome.quantity is None or outcome.quantity <= 0:
            return None

        client_order_id = build_client_order_id(
            run_id, index, outcome.decision.symbol, outcome.order_side
        )
        existing = await self.repositories.orders.get_by_client_id(client_order_id)
        if existing is not None:
            await self.repositories.audit.log(
                created_at=iso_now(),
                event_type="order_duplicate_skipped",
                message="Order submission skipped because the client order ID already exists.",
                level="warning",
                run_id=run_id,
                metadata_json=json_dumps(
                    {"client_order_id": client_order_id, "symbol": outcome.decision.symbol}
                ),
            )
            return existing

        cost_basis = (
            decimal_str(position.average_entry_price)
            if position is not None and outcome.order_side == "sell"
            else None
        )
        internal_id = f"ord_{uuid.uuid4().hex}"
        now = iso_now()
        record = {
            "id": internal_id,
            "client_order_id": client_order_id,
            "run_id": run_id,
            "ai_decision_id": decision_id,
            "symbol": outcome.decision.symbol,
            "side": outcome.order_side,
            "quantity": decimal_str(outcome.quantity, "0.000001"),
            "notional": decimal_str(outcome.notional),
            "order_type": "market",
            "status": "pending_submit",
            "cost_basis_price": cost_basis,
            "created_at": now,
            "updated_at": now,
        }

        try:
            remote_existing = self.alpaca.get_order_by_client_id(client_order_id)
        except AlpacaError as exc:
            record["status"] = "submit_failed"
            record["error_message"] = (
                "The pre-submission order lookup failed; the order was not submitted."
            )
            try:
                await self.repositories.orders.create(record)
            except DuplicateOrderError:
                return await self.repositories.orders.get_by_client_id(client_order_id)
            await self.repositories.audit.log(
                created_at=iso_now(),
                event_type="order_preflight_failed",
                message="Could not verify whether the order already exists; submission skipped.",
                level="error",
                run_id=run_id,
                metadata_json=json_dumps(
                    {"client_order_id": client_order_id, "reason": type(exc).__name__}
                ),
            )
            return await self.repositories.orders.get_by_client_id(client_order_id)

        if remote_existing is not None:
            record["status"] = str(remote_existing.get("status") or "unknown")
            record["alpaca_order_id"] = remote_existing.get("id")
            record["submitted_at"] = remote_existing.get("submitted_at")
            record["filled_avg_price"] = remote_existing.get("filled_avg_price")
            record["filled_quantity"] = remote_existing.get("filled_qty")
            record["filled_at"] = remote_existing.get("filled_at")
            self._apply_realized(record)
            try:
                await self.repositories.orders.create(record)
            except DuplicateOrderError:
                return await self.repositories.orders.get_by_client_id(client_order_id)
            await self.repositories.audit.log(
                created_at=iso_now(),
                event_type="order_existing_reconciled",
                message="Recovered an existing Alpaca order without resubmitting it.",
                run_id=run_id,
                metadata_json=json_dumps({"client_order_id": client_order_id}),
            )
            return record

        try:
            await self.repositories.orders.create(record)
        except DuplicateOrderError:
            return await self.repositories.orders.get_by_client_id(client_order_id)

        try:
            response = self.alpaca.submit_order(
                symbol=outcome.decision.symbol,
                side=outcome.order_side,
                quantity=outcome.quantity,
                client_order_id=client_order_id,
            )
        except AlpacaOrderUncertainError as exc:
            await self.repositories.orders.update_submission(
                client_order_id,
                status="submission_uncertain",
                alpaca_order_id=None,
                submitted_at=None,
                updated_at=iso_now(),
                error_message=str(exc),
            )
            await self.reconcile_one(client_order_id)
            await self.repositories.audit.log(
                created_at=iso_now(),
                event_type="order_submission_uncertain",
                message="An order submission was uncertain; it was reconciled, not retried.",
                level="error",
                run_id=run_id,
                metadata_json=json_dumps({"client_order_id": client_order_id}),
            )
            return await self.repositories.orders.get_by_client_id(client_order_id)
        except AlpacaError as exc:
            await self.repositories.orders.update_submission(
                client_order_id,
                status="submit_failed",
                alpaca_order_id=None,
                submitted_at=None,
                updated_at=iso_now(),
                error_message=str(exc),
            )
            await self.repositories.audit.log(
                created_at=iso_now(),
                event_type="order_submit_failed",
                message="Alpaca rejected or failed an order submission.",
                level="error",
                run_id=run_id,
                metadata_json=json_dumps(
                    {
                        "client_order_id": client_order_id,
                        "symbol": outcome.decision.symbol,
                        "reason": str(exc)[:250],
                    }
                ),
            )
            return await self.repositories.orders.get_by_client_id(client_order_id)

        status = str(response.get("status") or "unknown")
        record["alpaca_order_id"] = response.get("id")
        record["status"] = status
        record["filled_avg_price"] = response.get("filled_avg_price")
        record["filled_quantity"] = response.get("filled_qty")
        record["filled_at"] = response.get("filled_at")
        record["submitted_at"] = response.get("submitted_at") or iso_now()
        self._apply_realized(record)
        await self.repositories.orders.update_submission(
            client_order_id,
            status=status,
            alpaca_order_id=response.get("id"),
            submitted_at=record["submitted_at"],
            updated_at=iso_now(),
            filled_avg_price=response.get("filled_avg_price"),
            filled_quantity=response.get("filled_qty"),
            filled_at=response.get("filled_at"),
        )
        if record.get("realized_pl") is not None:
            await self.repositories.orders.update_from_alpaca(
                {
                    **response,
                    "status": status,
                    "client_order_id": client_order_id,
                },
                realized_pl=record.get("realized_pl"),
                realized_pl_pct=record.get("realized_pl_pct"),
                updated_at=iso_now(),
            )
        if status in TERMINAL_FAILURE_STATUSES:
            await self.repositories.audit.log(
                created_at=iso_now(),
                event_type="order_rejected",
                message="Alpaca returned a failed order status.",
                level="warning",
                run_id=run_id,
                metadata_json=json_dumps({"client_order_id": client_order_id, "status": status}),
            )
        return await self.repositories.orders.get_by_client_id(client_order_id)

    async def reconcile_one(self, client_order_id: str) -> dict[str, Any] | None:
        row = await self.repositories.orders.get_by_client_id(client_order_id)
        if row is None:
            return None
        try:
            remote = self.alpaca.get_order_by_client_id(client_order_id)
        except AlpacaError:
            return row
        if remote is None:
            if row.get("status") == "pending_submit":
                await self.repositories.orders.update_submission(
                    client_order_id,
                    status="submit_failed",
                    alpaca_order_id=None,
                    submitted_at=None,
                    updated_at=iso_now(),
                    error_message=(
                        "The order was never confirmed as submitted and was not retried."
                    ),
                )
            return await self.repositories.orders.get_by_client_id(client_order_id)

        realized_pl, realized_pct = self._realized_values(
            row.get("side"),
            row.get("cost_basis_price"),
            remote.get("filled_avg_price"),
            remote.get("filled_qty"),
        )
        await self.repositories.orders.update_from_alpaca(
            remote,
            realized_pl=realized_pl,
            realized_pl_pct=realized_pct,
            updated_at=iso_now(),
        )
        return await self.repositories.orders.get_by_client_id(client_order_id)

    async def reconcile_open_orders(self, limit: int = 50) -> int:
        rows = await self.repositories.orders.open_for_reconcile(limit)
        updated = 0
        for row in rows:
            client_order_id = row.get("client_order_id")
            if not client_order_id:
                continue
            try:
                await self.reconcile_one(str(client_order_id))
                updated += 1
            except AlpacaError:
                continue
        return updated

    def _apply_realized(self, record: dict[str, Any]) -> None:
        realized_pl, realized_pct = self._realized_values(
            record.get("side"),
            record.get("cost_basis_price"),
            record.get("filled_avg_price"),
            record.get("filled_quantity"),
        )
        if realized_pl is not None:
            record["realized_pl"] = realized_pl
        if realized_pct is not None:
            record["realized_pl_pct"] = realized_pct

    @staticmethod
    def _realized_values(
        side: Any,
        cost_basis: Any,
        filled_avg_price: Any,
        filled_quantity: Any,
    ) -> tuple[str | None, str | None]:
        if str(side or "").lower() != "sell":
            return None, None
        basis = decimal_value(cost_basis)
        fill = decimal_value(filled_avg_price)
        quantity = decimal_value(filled_quantity)
        if basis <= 0 or fill <= 0 or quantity <= 0:
            return None, None
        realized = (fill - basis) * quantity
        percentage = ((fill - basis) / basis) * Decimal("100")
        return decimal_str(realized), decimal_str(percentage, "0.0001")
