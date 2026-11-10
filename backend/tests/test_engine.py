from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from core.clock import iso_now
from core.errors import AlpacaError, LlmProviderError, SkipCycle
from services.trading.engine import TradingEngine
from services.trading.scheduler import run_scheduled_cycle
from tests.fakes import FakeAlpaca, FakeLlm


async def enable_trading(repositories):
    await repositories.trading_config.set_trading_enabled(True, iso_now())


def make_engine(fake_env, repositories, alpaca, llm, captured=None):
    def factory(config, api_key):
        if captured is not None:
            captured.append(config)
        return llm

    return TradingEngine(
        fake_env,
        repositories=repositories,
        alpaca=alpaca,
        llm_factory=factory,
    )


async def test_manual_cycle_records_decisions_and_orders(fake_env, repositories):
    await enable_trading(repositories)
    alpaca = FakeAlpaca()
    llm = FakeLlm()
    engine = make_engine(fake_env, repositories, alpaca, llm)

    result = await engine.trigger(
        trigger_type="manual",
        scheduled_at=datetime.now(tz=UTC),
        enforce_interval=False,
    )

    assert result.status == "completed"
    assert result.decision_count == 2
    assert result.order_count == 1
    assert len(alpaca.submitted_orders) == 1
    assert alpaca.submitted_orders[0]["symbol"] == "AAPL"
    assert alpaca.submitted_orders[0]["side"] == "buy"

    decisions = await repositories.decisions.list_by_run(result.run_id)
    assert {item["symbol"] for item in decisions} == {"AAPL", "MSFT"}
    assert {item["action"] for item in decisions} == {"BUY", "HOLD"}
    orders = await repositories.orders.list_by_run(result.run_id)
    assert len(orders) == 1
    assert orders[0]["client_order_id"].startswith("ai-")
    run = await repositories.runs.get(result.run_id)
    assert run is not None
    assert run["status"] == "completed"
    assert run["market_assessment"] == "Cautiously constructive."
    assert await repositories.portfolio.count() == 1


async def test_risk_rejection_prevents_order(fake_env, repositories):
    await enable_trading(repositories)
    payload = {
        "market_assessment": "Uncertain.",
        "portfolio_assessment": "No room.",
        "decisions": [
            {
                "symbol": "AAPL",
                "action": "BUY",
                    "notional_usd": 20000,
                "confidence": 0.9,
                "summary": "Too large.",
            }
        ],
    }
    alpaca = FakeAlpaca()
    engine = make_engine(fake_env, repositories, alpaca, FakeLlm(payload))

    result = await engine.trigger(
        trigger_type="manual",
        scheduled_at=datetime.now(tz=UTC),
        enforce_interval=False,
    )

    assert result.status == "completed"
    assert result.order_count == 0
    assert alpaca.submitted_orders == []
    decisions = await repositories.decisions.list_by_run(result.run_id)
    assert len(decisions) == 1
    assert decisions[0]["risk_status"] == "rejected"
    assert "maximum order size" in decisions[0]["risk_reason"]


async def test_failed_llm_creates_failed_run_and_no_orders(fake_env, repositories):
    await enable_trading(repositories)
    alpaca = FakeAlpaca()
    engine = make_engine(fake_env, repositories, alpaca, FakeLlm(fail=True))

    with pytest.raises(LlmProviderError):
        await engine.trigger(
            trigger_type="manual",
            scheduled_at=datetime.now(tz=UTC),
            enforce_interval=False,
        )

    unsigned = await repositories.runs.list(limit=10)
    assert len(unsigned) == 1
    assert unsigned[0]["status"] == "failed"
    assert alpaca.submitted_orders == []
    decisions = await repositories.decisions.list_by_run(unsigned[0]["id"])
    assert decisions == []


async def test_paused_trading_prevents_cycle(fake_env, repositories):
    engine = make_engine(fake_env, repositories, FakeAlpaca(), FakeLlm())
    with pytest.raises(SkipCycle):
        await engine.trigger(
            trigger_type="manual",
            scheduled_at=datetime.now(tz=UTC),
            enforce_interval=False,
        )
    assert await repositories.runs.list(limit=10) == []


async def test_active_duplicate_run_is_prevented(fake_env, repositories):
    await enable_trading(repositories)
    now = iso_now()
    await repositories.runs.create(
        {
            "id": "active-run",
            "run_key": "active-run-key",
            "trigger_type": "manual",
            "scheduled_at": now,
            "started_at": now,
            "created_at": now,
        }
    )
    engine = make_engine(fake_env, repositories, FakeAlpaca(), FakeLlm())
    with pytest.raises(SkipCycle, match="already running"):
        await engine.trigger(
            trigger_type="manual",
            scheduled_at=datetime.now(tz=UTC),
            enforce_interval=False,
        )
    assert len(await repositories.runs.list(limit=10)) == 1


async def test_cron_market_closed_skips_without_llm(fake_env, repositories):
    await enable_trading(repositories)
    alpaca = FakeAlpaca(market_open=False)
    llm = FakeLlm()
    engine = make_engine(fake_env, repositories, alpaca, llm)
    scheduled = datetime.now(tz=UTC)
    controller = SimpleNamespace(
        cron="*/30 * * * 2-6", scheduledTime=int(scheduled.timestamp() * 1000)
    )

    result = await run_scheduled_cycle(fake_env, controller, engine=engine)

    assert result is None
    assert llm.calls == []
    assert await repositories.runs.list(limit=10) == []


async def test_cron_interval_is_enforced(fake_env, repositories):
    await enable_trading(repositories)
    alpaca = FakeAlpaca()
    llm = FakeLlm()
    engine = make_engine(fake_env, repositories, alpaca, llm)
    base = datetime.now(tz=UTC) - timedelta(hours=2)

    first = await run_scheduled_cycle(
        fake_env,
        SimpleNamespace(cron="*/30 * * * 2-6", scheduledTime=int(base.timestamp() * 1000)),
        engine=engine,
    )
    skipped = await run_scheduled_cycle(
        fake_env,
        SimpleNamespace(
            cron="*/30 * * * 2-6",
            scheduledTime=int((base + timedelta(minutes=30)).timestamp() * 1000),
        ),
        engine=engine,
    )
    second = await run_scheduled_cycle(
        fake_env,
        SimpleNamespace(
            cron="*/30 * * * 2-6",
            scheduledTime=int((base + timedelta(hours=1)).timestamp() * 1000),
        ),
        engine=engine,
    )

    assert first is not None
    assert skipped is None
    assert second is not None
    assert len(await repositories.runs.list(limit=10)) == 2


async def test_provider_switch_takes_effect_without_code_change(fake_env, repositories):
    await enable_trading(repositories)
    captured = []
    alpaca = FakeAlpaca()
    engine = make_engine(fake_env, repositories, alpaca, FakeLlm(), captured)
    await engine.trigger(
        trigger_type="manual",
        scheduled_at=datetime.now(tz=UTC),
        enforce_interval=False,
    )

    await repositories.database.execute(
        """
        UPDATE llm_config SET
            provider_id = 'deepseek',
            base_url = 'https://api.deepseek.com/v1',
            model_id = 'deepseek-chat',
            display_name = 'DeepSeek',
            api_key_secret_name = 'DEEPSEEK_API_KEY',
            updated_at = ?
        WHERE id = 1
        """,
        (iso_now(),),
    )
    await engine.trigger(
        trigger_type="manual",
        scheduled_at=datetime.now(tz=UTC),
        enforce_interval=False,
    )

    assert captured[0].provider_id == "openrouter"
    assert captured[1].provider_id == "deepseek"
    assert captured[1].display_name == "DeepSeek"


async def test_order_submit_failure_is_recorded_without_retry(fake_env, repositories):
    await enable_trading(repositories)
    alpaca = FakeAlpaca(submit_error=AlpacaError("order rejected"))
    engine = make_engine(fake_env, repositories, alpaca, FakeLlm())

    result = await engine.trigger(
        trigger_type="manual",
        scheduled_at=datetime.now(tz=UTC),
        enforce_interval=False,
    )

    assert result.status == "completed"
    orders = await repositories.orders.list_by_run(result.run_id)
    assert len(orders) == 1
    assert orders[0]["status"] == "submit_failed"
    assert alpaca.submitted_orders == []
