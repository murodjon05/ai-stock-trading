from __future__ import annotations

from decimal import Decimal

import httpx
import pytest
import respx

from core.errors import AlpacaAuthenticationError
from services.alpaca.client import PAPER_TRADING_BASE_URL, AlpacaPaperClient


def account_response(**overrides) -> dict:
    data = {
        "equity": "15000.00",
        "last_equity": "14950.00",
        "cash": "13000.00",
        "buying_power": "26000.00",
        "portfolio_value": "15000.00",
        "long_market_value": "2000.00",
        "short_market_value": "0.00",
        "currency": "USD",
        "status": "ACTIVE",
    }
    data.update(overrides)
    return data


def test_client_is_hard_wired_to_paper_endpoint():
    client = AlpacaPaperClient(api_key="key", secret_key="secret")
    assert client.trading_base_url == PAPER_TRADING_BASE_URL
    assert "paper-api.alpaca.markets" in client.trading_base_url
    assert "api.alpaca.markets" not in client.trading_base_url.replace(
        "paper-api.alpaca.markets", ""
    )


@respx.mock
def test_verify_paper_account():
    route = respx.get("https://paper-api.alpaca.markets/v2/account").mock(
        return_value=httpx.Response(200, json=account_response())
    )
    client = AlpacaPaperClient(api_key="key", secret_key="secret")
    account = client.verify_paper_account()
    assert account.equity == Decimal("15000.00")
    assert account.status == "ACTIVE"
    assert route.called


@respx.mock
def test_verify_paper_account_rejects_inactive_account():
    respx.get("https://paper-api.alpaca.markets/v2/account").mock(
        return_value=httpx.Response(200, json=account_response(status="ACCOUNT_BLOCKED"))
    )
    client = AlpacaPaperClient(api_key="key", secret_key="secret")
    with pytest.raises(AlpacaAuthenticationError):
        client.verify_paper_account()


@respx.mock
def test_verify_paper_account_rejects_restricted_account():
    respx.get("https://paper-api.alpaca.markets/v2/account").mock(
        return_value=httpx.Response(200, json=account_response(trading_blocked=True))
    )
    client = AlpacaPaperClient(api_key="key", secret_key="secret")
    with pytest.raises(AlpacaAuthenticationError):
        client.verify_paper_account()


@respx.mock
def test_submit_order_uses_market_day_and_no_extended_hours():
    route = respx.post("https://paper-api.alpaca.markets/v2/orders").mock(
        return_value=httpx.Response(
            200,
            json={
                "id": "alpaca-1",
                "client_order_id": "client-1",
                "status": "accepted",
                "submitted_at": "2026-01-01T15:00:00Z",
                "filled_qty": "0",
            },
        )
    )
    client = AlpacaPaperClient(api_key="key", secret_key="secret")
    result = client.submit_order(
        symbol="AAPL",
        side="buy",
        quantity=Decimal("1.5"),
        client_order_id="client-1",
    )
    assert result["id"] == "alpaca-1"
    request = route.calls.last.request
    body = request.read().decode()
    assert '"type":"market"' in body
    assert '"time_in_force":"day"' in body
    assert '"extended_hours":false' in body


@respx.mock
def test_snapshot_parsing():
    respx.get("https://data.alpaca.markets/v2/stocks/snapshots").mock(
        return_value=httpx.Response(
            200,
            json={
                "AAPL": {
                    "latestTrade": {"p": 101.5, "t": "2026-01-01T15:00:00.123456789Z"},
                    "latestQuote": {"bp": 101.4, "ap": 101.6},
                    "dailyBar": {"o": 100, "h": 102, "l": 99, "c": 101.5, "v": 1000},
                    "prevDailyBar": {"c": 100},
                }
            },
        )
    )
    client = AlpacaPaperClient(api_key="key", secret_key="secret")
    quote = client.get_quote("AAPL")
    assert quote.price == Decimal("101.5")
    assert quote.previous_close == Decimal("100")
    assert quote.volume == 1000
    assert quote.timestamp is not None


@respx.mock
def test_missing_order_by_client_id_returns_none():
    respx.get("https://paper-api.alpaca.markets/v2/orders:by_client_order_id").mock(
        return_value=httpx.Response(404, json={"message": "not found"})
    )
    client = AlpacaPaperClient(api_key="key", secret_key="secret")
    assert client.get_order_by_client_id("missing") is None
