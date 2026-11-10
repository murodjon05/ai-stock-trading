from __future__ import annotations

import pytest

from core.clock import iso_now
from db.repositories import DuplicateOrderError, DuplicateRunError
from models.config import TradingConfig


async def test_seed_configuration(repositories):
    llm = await repositories.llm_config.get_active_row()
    assert llm is not None
    assert llm["provider_id"] == "openrouter"
    assert llm["api_key_secret_name"] == "OPENROUTER_API_KEY"

    trading = await repositories.trading_config.get_row()
    assert trading is not None
    config = TradingConfig.from_row(trading)
    assert config.initial_equity_usd == 100000
    assert config.target_equity_usd == 120000
    assert config.trading_enabled is False
    assert "AAPL" in config.watchlist


async def test_llm_config_provider_switch(repositories, fake_env):
    await repositories.database.execute(
        """
        UPDATE llm_config SET provider_id = 'deepseek',
            base_url = 'https://api.deepseek.com/v1',
            model_id = 'deepseek-chat', display_name = 'DeepSeek',
            api_key_secret_name = 'DEEPSEEK_API_KEY'
        WHERE id = 1
        """
    )
    from services.llm.config import LlmConfigService

    service = LlmConfigService(fake_env, repositories)
    config = await service.load_active()
    assert config.provider_id == "deepseek"
    assert config.base_url == "https://api.deepseek.com/v1"
    assert config.model_id == "deepseek-chat"
    assert config.display_name == "DeepSeek"
    assert service.api_key(config) == "test-deepseek-key"


async def test_missing_llm_secret_is_reported(repositories, fake_env):
    fake_env.DEEPSEEK_API_KEY = ""
    await repositories.database.execute(
        "UPDATE llm_config SET api_key_secret_name = 'DEEPSEEK_API_KEY' WHERE id = 1"
    )
    from core.errors import ConfigurationError
    from services.llm.config import LlmConfigService

    service = LlmConfigService(fake_env, repositories)
    with pytest.raises(ConfigurationError):
        await service.load_active()


async def test_decision_run_unique_key(repositories):
    now = iso_now()
    record = {
        "id": "run-1",
        "run_key": "cron-1",
        "trigger_type": "cron",
        "scheduled_at": now,
        "started_at": now,
        "created_at": now,
    }
    await repositories.runs.create(record)
    with pytest.raises(DuplicateRunError):
        await repositories.runs.create({**record, "id": "run-2"})


async def test_order_unique_client_id(repositories):
    now = iso_now()
    await repositories.runs.create(
        {
            "id": "run-1",
            "run_key": "manual-1",
            "trigger_type": "manual",
            "scheduled_at": now,
            "started_at": now,
            "created_at": now,
        }
    )
    order = {
        "id": "order-1",
        "client_order_id": "client-1",
        "run_id": "run-1",
        "symbol": "AAPL",
        "side": "buy",
        "quantity": "1",
        "notional": "100.00",
        "status": "new",
        "created_at": now,
        "updated_at": now,
    }
    await repositories.orders.create(order)
    with pytest.raises(DuplicateOrderError):
        await repositories.orders.create({**order, "id": "order-2"})


async def test_snapshot_history(repositories):
    now = iso_now()
    await repositories.portfolio.create(
        {
            "captured_at": now,
            "total_equity": "15000.00",
            "cash": "15000.00",
            "buying_power": "15000.00",
            "invested_value": "0.00",
            "daily_pl": "0.00",
            "total_pl": "0.00",
            "daily_return": "0.000000",
            "total_return": "0.000000",
            "created_at": now,
        }
    )
    latest = await repositories.portfolio.latest()
    assert latest is not None
    assert latest["total_equity"] == "15000.00"
    assert await repositories.portfolio.count() == 1
