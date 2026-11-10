from __future__ import annotations

import json
from decimal import Decimal

from models.config import TradingConfig
from models.domain import Account, Position
from services.llm.schemas import parse_llm_analysis
from services.risk.engine import RiskEngine


def config(**overrides) -> TradingConfig:
    data = {
        "initial_equity_usd": "15000",
        "target_equity_usd": "20000",
        "target_period_days": 30,
        "decision_interval_hours": 1,
        "market_timezone": "America/New_York",
        "watchlist": ["AAPL", "MSFT", "NVDA"],
        "max_position_percentage": "0.20",
        "max_portfolio_exposure": "0.75",
        "max_daily_loss_percentage": "0.025",
        "max_drawdown_percentage": "0.10",
        "max_open_positions": 6,
        "max_order_notional_usd": "1500",
        "min_cash_reserve_percentage": "0.25",
        "duplicate_order_window_minutes": 120,
        "trading_enabled": True,
    }
    data.update(overrides)
    return TradingConfig.model_validate(data)


def account(**overrides) -> Account:
    data = {
        "equity": Decimal("15000"),
        "last_equity": Decimal("15000"),
        "cash": Decimal("15000"),
        "buying_power": Decimal("15000"),
        "portfolio_value": Decimal("15000"),
        "long_market_value": Decimal("0"),
        "short_market_value": Decimal("0"),
        "currency": "USD",
        "status": "ACTIVE",
    }
    data.update(overrides)
    return Account(**data)


def position(symbol="AAPL", quantity="10", price="100", value="1000") -> Position:
    return Position(
        symbol=symbol,
        quantity=Decimal(quantity),
        side="long",
        average_entry_price=Decimal("90"),
        current_price=Decimal(price),
        market_value=Decimal(value),
        cost_basis=Decimal("900"),
        unrealized_pl=Decimal("100"),
        unrealized_pl_percentage=Decimal("0.1111"),
    )


def analysis(action="BUY", symbol="AAPL", notional=500) -> object:
    return parse_llm_analysis(
        json.dumps(
            {
                "market_assessment": "Neutral.",
                "portfolio_assessment": "Within limits.",
                "decisions": [
                    {
                        "symbol": symbol,
                        "action": action,
                        "notional_usd": notional,
                        "confidence": 0.7,
                        "summary": "Test decision.",
                    }
                ],
            }
        )
    )


def evaluate(
    decision,
    *,
    cfg=None,
    acct=None,
    positions=None,
    quotes=None,
    market_open=True,
    peak="15000",
    recent=None,
):
    engine = RiskEngine(
        cfg or config(),
        acct or account(),
        positions or [],
        quotes or {"AAPL": Decimal("100"), "MSFT": Decimal("100"), "NVDA": Decimal("100")},
        market_open=market_open,
        peak_equity=Decimal(peak),
        recent_orders=recent or [],
    )
    return engine.evaluate(decision)[0]


def test_buy_is_approved_within_limits():
    outcome = evaluate(analysis("BUY", "AAPL", 500))
    assert outcome.risk_status == "approved"
    assert outcome.quantity == Decimal("5")
    assert outcome.notional == Decimal("500")


def test_buy_rejected_over_max_order():
    outcome = evaluate(analysis("BUY", "AAPL", 2000))
    assert outcome.risk_status == "rejected"
    assert "maximum order size" in (outcome.risk_reason or "")


def test_buy_rejected_over_position_allocation():
    cfg = config(max_order_notional_usd="5000")
    outcome = evaluate(analysis("BUY", "AAPL", 3100), cfg=cfg)
    assert outcome.risk_status == "rejected"
    assert "maximum allocation" in (outcome.risk_reason or "")


def test_buy_rejected_over_total_exposure():
    cfg = config(
        max_order_notional_usd="5000",
        max_position_percentage="0.25",
        max_portfolio_exposure="0.40",
        min_cash_reserve_percentage="0",
    )
    outcomes = RiskEngine(
        cfg,
        account(),
        [],
        {"AAPL": Decimal("100"), "MSFT": Decimal("100"), "NVDA": Decimal("100")},
        market_open=True,
        peak_equity=Decimal("15000"),
        recent_orders=[],
    ).evaluate(
        parse_llm_analysis(
            json.dumps(
                {
                    "market_assessment": "Neutral.",
                    "portfolio_assessment": "Within limits.",
                    "decisions": [
                        {
                            "symbol": "AAPL",
                            "action": "BUY",
                            "notional_usd": 3000,
                            "confidence": 0.7,
                            "summary": "First.",
                        },
                        {
                            "symbol": "MSFT",
                            "action": "BUY",
                            "notional_usd": 3500,
                            "confidence": 0.7,
                            "summary": "Second.",
                        },
                    ],
                }
            )
        )
    )
    assert outcomes[0].risk_status == "approved"
    assert outcomes[1].risk_status == "rejected"
    assert "exposure" in (outcomes[1].risk_reason or "")


def test_buy_rejected_over_max_open_positions():
    cfg = config(max_open_positions=1)
    outcomes = RiskEngine(
        cfg,
        account(),
        [],
        {"AAPL": Decimal("100"), "MSFT": Decimal("100")},
        market_open=True,
        peak_equity=Decimal("15000"),
        recent_orders=[],
    ).evaluate(
        parse_llm_analysis(
            json.dumps(
                {
                    "market_assessment": "Neutral.",
                    "portfolio_assessment": "Within limits.",
                    "decisions": [
                        {
                            "symbol": "AAPL",
                            "action": "BUY",
                            "notional_usd": 1000,
                            "confidence": 0.7,
                            "summary": "First.",
                        },
                        {
                            "symbol": "MSFT",
                            "action": "BUY",
                            "notional_usd": 1000,
                            "confidence": 0.7,
                            "summary": "Second.",
                        },
                    ],
                }
            )
        )
    )
    assert outcomes[0].risk_status == "approved"
    assert outcomes[1].risk_status == "rejected"
    assert "open positions" in (outcomes[1].risk_reason or "")


def test_buy_rejected_when_cash_reserve_breached():
    cfg = config(min_cash_reserve_percentage="0.90", max_order_notional_usd="5000")
    outcome = evaluate(analysis("BUY", "AAPL", 2000), cfg=cfg)
    assert outcome.risk_status == "rejected"
    assert "cash reserve" in (outcome.risk_reason or "")


def test_daily_loss_blocks_buy_but_allows_sell():
    acct = account(
        equity=Decimal("14700"),
        last_equity=Decimal("15000"),
        cash=Decimal("13700"),
        long_market_value=Decimal("1000"),
    )
    cfg = config(max_daily_loss_percentage="0.015")
    buy = evaluate(
        analysis("BUY", "AAPL", 500),
        cfg=cfg,
        acct=acct,
        positions=[position()],
    )
    sell = evaluate(
        analysis("SELL", "AAPL", 500),
        cfg=cfg,
        acct=acct,
        positions=[position()],
    )
    assert buy.risk_status == "rejected"
    assert "daily loss" in (buy.risk_reason or "")
    assert sell.risk_status == "approved"


def test_drawdown_blocks_buy():
    outcome = evaluate(analysis("BUY", "AAPL", 500), peak="17000")
    assert outcome.risk_status == "rejected"
    assert "drawdown" in (outcome.risk_reason or "")


def test_sell_rejects_oversell_and_missing_position():
    positions = [position()]
    oversell = evaluate(analysis("SELL", "AAPL", 1100), positions=positions)
    no_position = evaluate(analysis("SELL", "MSFT", 500), positions=positions)
    assert oversell.risk_status == "rejected"
    assert "exceeds" in (oversell.risk_reason or "")
    assert no_position.risk_status == "rejected"


def test_orders_blocked_outside_market_hours():
    buy = evaluate(analysis("BUY", "AAPL", 500), market_open=False)
    sell = evaluate(analysis("SELL", "AAPL", 500), positions=[position()], market_open=False)
    assert buy.risk_status == "rejected"
    assert sell.risk_status == "rejected"
    assert "market hours" in (buy.risk_reason or "")


def test_recent_duplicate_order_is_rejected():
    recent = [
        {
            "symbol": "AAPL",
            "side": "buy",
            "status": "filled",
            "created_at": "2026-01-01T00:00:00+00:00",
        }
    ]
    outcome = evaluate(analysis("BUY", "AAPL", 500), recent=recent)
    assert outcome.risk_status == "rejected"
    assert "duplicate-order" in (outcome.risk_reason or "")


def test_hold_is_valid_and_not_traded():
    outcome = evaluate(analysis("HOLD", "AAPL", 0))
    assert outcome.risk_status == "hold"
    assert outcome.quantity is None
