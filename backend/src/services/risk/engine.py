from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_DOWN, Decimal

from core.errors import LlmResponseError
from models.config import TradingConfig
from models.domain import Account, Position
from services.llm.schemas import LlmAnalysis, LlmTradeDecision

QTY_QUANTUM = Decimal("0.000001")
MONEY_QUANTUM = Decimal("0.01")


@dataclass(slots=True)
class RiskOutcome:
    decision: LlmTradeDecision
    risk_status: str
    risk_reason: str | None
    order_side: str | None = None
    price: Decimal | None = None
    quantity: Decimal | None = None
    notional: Decimal = Decimal("0")


class RiskEngine:
    """Independent risk checks. The LLM cannot bypass or modify these rules."""

    def __init__(
        self,
        config: TradingConfig,
        account: Account,
        positions: list[Position],
        quotes: dict[str, Decimal],
        *,
        market_open: bool,
        peak_equity: Decimal,
        recent_orders: list[dict],
    ):
        self.config = config
        self.account = account
        self.positions = positions
        self.quotes = quotes
        self.market_open = market_open
        self.peak_equity = max(peak_equity, account.equity)
        self.recent_orders = recent_orders

    def validate_universe(self, analysis: LlmAnalysis) -> None:
        allowed = set(self.config.watchlist) | {position.symbol for position in self.positions}
        unknown = [
            decision.symbol for decision in analysis.decisions if decision.symbol not in allowed
        ]
        if unknown:
            raise LlmResponseError(
                "The model proposed symbols outside the permitted watchlist/positions: "
                + ", ".join(sorted(set(unknown)))
            )

    def evaluate(self, analysis: LlmAnalysis) -> list[RiskOutcome]:
        self.validate_universe(analysis)
        projected = _ProjectedPortfolio.from_account(self.account, self.positions)
        outcomes: list[RiskOutcome] = []

        daily_loss_breached = False
        drawdown_breached = False
        if self.account.last_equity > 0:
            daily_return = self.account.daily_pl / self.account.last_equity
            daily_loss_breached = daily_return <= -(self.config.max_daily_loss_percentage)
        if self.peak_equity > 0:
            drawdown = (self.peak_equity - self.account.equity) / self.peak_equity
            drawdown_breached = drawdown >= self.config.max_drawdown_percentage

        for decision in analysis.decisions:
            if decision.action == "HOLD":
                outcomes.append(
                    RiskOutcome(
                        decision=decision,
                        risk_status="hold",
                        risk_reason="No trade proposed.",
                    )
                )
                continue

            if not self.market_open:
                outcomes.append(
                    self._reject(decision, "Orders are only permitted during regular market hours.")
                )
                continue

            price = self._price_for(decision.symbol)
            if price is None or price <= 0:
                outcomes.append(self._reject(decision, "A reliable current price is unavailable."))
                continue

            if self._is_duplicate(decision):
                outcomes.append(
                    self._reject(
                        decision,
                        "A recent order for the same symbol and side is still within the "
                        "duplicate-order window.",
                    )
                )
                continue

            if decision.action == "BUY":
                outcome = self._evaluate_buy(
                    decision,
                    projected,
                    price,
                    daily_loss_breached=daily_loss_breached,
                    drawdown_breached=drawdown_breached,
                )
            else:
                outcome = self._evaluate_sell(decision, projected, price)
            outcomes.append(outcome)

        return outcomes

    def _evaluate_buy(
        self,
        decision: LlmTradeDecision,
        projected: _ProjectedPortfolio,
        price: Decimal,
        *,
        daily_loss_breached: bool,
        drawdown_breached: bool,
    ) -> RiskOutcome:
        if daily_loss_breached:
            return self._reject(
                decision, "New purchases are blocked by the maximum daily loss limit."
            )
        if drawdown_breached:
            return self._reject(
                decision, "New purchases are blocked by the maximum portfolio drawdown limit."
            )

        requested = decision.notional_usd.quantize(MONEY_QUANTUM, rounding=ROUND_DOWN)
        if requested <= 0:
            return self._reject(decision, "BUY notional must be positive.")
        if requested > self.config.max_order_notional_usd:
            return self._reject(
                decision,
                "BUY notional exceeds the maximum order size of "
                f"${self.config.max_order_notional_usd}.",
            )

        quantity = (requested / price).quantize(QTY_QUANTUM, rounding=ROUND_DOWN)
        if quantity <= 0:
            return self._reject(decision, "Calculated share quantity is too small.")
        actual_notional = (quantity * price).quantize(MONEY_QUANTUM, rounding=ROUND_DOWN)

        equity = projected.equity
        if equity <= 0:
            return self._reject(decision, "Account equity is unavailable.")

        reserve_required = (equity * self.config.min_cash_reserve_percentage).quantize(
            MONEY_QUANTUM, rounding=ROUND_DOWN
        )
        if projected.cash - actual_notional < reserve_required:
            return self._reject(decision, "The order would breach the minimum cash reserve.")

        current_value = projected.position_values.get(decision.symbol, Decimal("0"))
        new_allocation = (current_value + actual_notional) / equity
        if new_allocation > self.config.max_position_percentage:
            return self._reject(
                decision, "The order would exceed the maximum allocation for this symbol."
            )

        new_exposure = (projected.invested_value + actual_notional) / equity
        if new_exposure > self.config.max_portfolio_exposure:
            return self._reject(decision, "The order would exceed the maximum portfolio exposure.")

        if (
            decision.symbol not in projected.position_quantities
            and projected.open_position_count + 1 > self.config.max_open_positions
        ):
            return self._reject(
                decision, "The order would exceed the maximum number of open positions."
            )

        projected.apply_buy(decision.symbol, quantity, actual_notional)
        return RiskOutcome(
            decision=decision,
            risk_status="approved",
            risk_reason="Approved by the independent risk engine.",
            order_side="buy",
            price=price,
            quantity=quantity,
            notional=actual_notional,
        )

    def _evaluate_sell(
        self,
        decision: LlmTradeDecision,
        projected: _ProjectedPortfolio,
        price: Decimal,
    ) -> RiskOutcome:
        quantity_owned = projected.position_quantities.get(decision.symbol, Decimal("0"))
        if quantity_owned <= 0:
            return self._reject(decision, "No long position is available to sell.")
        position_value = projected.position_values.get(decision.symbol, Decimal("0"))
        requested = decision.notional_usd.quantize(MONEY_QUANTUM, rounding=ROUND_DOWN)
        if requested <= 0:
            return self._reject(decision, "SELL notional must be positive.")
        if requested > position_value * Decimal("1.02"):
            return self._reject(
                decision, "SELL notional exceeds the current market value of the position."
            )
        if requested > self.config.max_order_notional_usd:
            return self._reject(
                decision,
                "SELL notional exceeds the maximum order size of "
                f"${self.config.max_order_notional_usd}.",
            )

        quantity = (requested / price).quantize(QTY_QUANTUM, rounding=ROUND_DOWN)
        if quantity <= 0:
            return self._reject(decision, "Calculated share quantity is too small.")
        if quantity > quantity_owned:
            quantity = quantity_owned
        actual_notional = (quantity * price).quantize(MONEY_QUANTUM, rounding=ROUND_DOWN)
        if actual_notional <= 0:
            return self._reject(decision, "Calculated sell value is too small.")
        if actual_notional > self.config.max_order_notional_usd:
            return self._reject(
                decision,
                "SELL notional exceeds the maximum order size of "
                f"${self.config.max_order_notional_usd}.",
            )

        projected.apply_sell(decision.symbol, quantity, actual_notional)
        return RiskOutcome(
            decision=decision,
            risk_status="approved",
            risk_reason="Approved by the independent risk engine.",
            order_side="sell",
            price=price,
            quantity=quantity,
            notional=actual_notional,
        )

    def _price_for(self, symbol: str) -> Decimal | None:
        price = self.quotes.get(symbol)
        if price is not None and price > 0:
            return price
        for position in self.positions:
            if position.symbol == symbol and position.current_price > 0:
                return position.current_price
        return None

    def _is_duplicate(self, decision: LlmTradeDecision) -> bool:
        if self.config.duplicate_order_window_minutes <= 0:
            return False
        ignored_statuses = {"rejected", "submit_failed", "canceled", "expired"}
        side = decision.action.lower()
        for order in self.recent_orders:
            if str(order.get("symbol", "")).upper() != decision.symbol:
                continue
            if str(order.get("side", "")).lower() != side:
                continue
            if str(order.get("status", "")).lower() in ignored_statuses:
                continue
            return True
        return False

    @staticmethod
    def _reject(decision: LlmTradeDecision, reason: str) -> RiskOutcome:
        return RiskOutcome(
            decision=decision,
            risk_status="rejected",
            risk_reason=reason,
        )


@dataclass
class _ProjectedPortfolio:
    equity: Decimal
    cash: Decimal
    invested_value: Decimal
    position_quantities: dict[str, Decimal]
    position_values: dict[str, Decimal]
    open_position_count: int

    @classmethod
    def from_account(cls, account: Account, positions: list[Position]) -> _ProjectedPortfolio:
        quantities: dict[str, Decimal] = {}
        values: dict[str, Decimal] = {}
        for position in positions:
            if position.quantity > 0:
                quantities[position.symbol] = position.quantity
                values[position.symbol] = position.market_value
        return cls(
            equity=account.equity,
            cash=account.cash,
            invested_value=account.long_market_value,
            position_quantities=quantities,
            position_values=values,
            open_position_count=len(quantities),
        )

    def apply_buy(self, symbol: str, quantity: Decimal, notional: Decimal) -> None:
        self.cash -= notional
        self.invested_value += notional
        if symbol not in self.position_quantities:
            self.open_position_count += 1
            self.position_quantities[symbol] = Decimal("0")
            self.position_values[symbol] = Decimal("0")
        self.position_quantities[symbol] += quantity
        self.position_values[symbol] += notional

    def apply_sell(self, symbol: str, quantity: Decimal, notional: Decimal) -> None:
        remaining = self.position_quantities.get(symbol, Decimal("0")) - quantity
        if remaining <= 0:
            self.position_quantities.pop(symbol, None)
            self.position_values.pop(symbol, None)
            self.open_position_count = max(0, self.open_position_count - 1)
        else:
            self.position_quantities[symbol] = remaining
            self.position_values[symbol] = max(
                Decimal("0"), self.position_values.get(symbol, Decimal("0")) - notional
            )
        self.cash += notional
        self.invested_value = max(Decimal("0"), self.invested_value - notional)
