from __future__ import annotations

import httpx
import respx

from tests.conftest import FakeD1


def account_json(equity: str = "100000.00") -> dict:
    return {
        "equity": equity,
        "last_equity": equity,
        "cash": equity,
        "buying_power": equity,
        "portfolio_value": equity,
        "long_market_value": "0.00",
        "short_market_value": "0.00",
        "currency": "USD",
        "status": "ACTIVE",
    }


def test_health_is_public(api_client):
    response = api_client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["database"] == "ok"


def test_protected_routes_require_auth(api_client):
    assert api_client.get("/api/dashboard/summary").status_code == 401
    assert (
        api_client.get("/api/dashboard/summary", headers={"X-API-Key": "wrong"}).status_code == 401
    )


def test_cors_allows_only_configured_origin(api_client, auth_headers):
    allowed = api_client.options(
        "/api/config/llm",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert allowed.status_code == 204
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:5173"

    denied = api_client.options(
        "/api/config/llm",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert denied.status_code == 403


def test_llm_config_never_returns_api_key(api_client, auth_headers):
    response = api_client.get("/api/config/llm", headers=auth_headers)
    assert response.status_code == 200
    payload = response.json()
    assert payload["provider_id"] == "openrouter"
    assert payload["credential_configured"] is True
    assert "test-openrouter-key" not in response.text
    assert "api_key" not in payload


def test_trading_config_endpoint(api_client, auth_headers):
    response = api_client.get("/api/config/trading", headers=auth_headers)
    assert response.status_code == 200
    payload = response.json()
    assert payload["trading_enabled"] is False
    assert payload["initial_equity_usd"] == "100000.00"


@respx.mock
def test_dashboard_summary_uses_live_account(api_client, auth_headers):
    respx.get("https://paper-api.alpaca.markets/v2/account").mock(
        return_value=httpx.Response(200, json=account_json())
    )
    respx.get("https://paper-api.alpaca.markets/v2/clock").mock(
        return_value=httpx.Response(
            200,
            json={
                "is_open": True,
                "next_open": "2026-01-02T14:30:00Z",
                "next_close": "2026-01-02T21:00:00Z",
                "timestamp": "2026-01-02T15:00:00Z",
            },
        )
    )
    response = api_client.get("/api/dashboard/summary", headers=auth_headers)
    assert response.status_code == 200
    payload = response.json()
    assert payload["account"]["equity"] == 100000.0
    assert payload["account"]["source"] == "live"
    assert payload["trading"]["alpaca_connected"] is True
    assert payload["objective"]["initial_equity_usd"] == 100000.0


@respx.mock
def test_market_quote_endpoint(api_client, auth_headers):
    respx.get("https://data.alpaca.markets/v2/stocks/snapshots").mock(
        return_value=httpx.Response(
            200,
            json={
                "AAPL": {
                    "latestTrade": {"p": 200.5, "t": "2026-01-02T15:00:00Z"},
                    "latestQuote": {"bp": 200.4, "ap": 200.6},
                    "dailyBar": {"o": 199, "h": 201, "l": 198, "c": 200.5, "v": 5000},
                    "prevDailyBar": {"c": 198},
                }
            },
        )
    )
    response = api_client.get("/api/market/quote/AAPL", headers=auth_headers)
    assert response.status_code == 200
    payload = response.json()
    assert payload["symbol"] == "AAPL"
    assert payload["price"] == 200.5


@respx.mock
def test_admin_llm_test(api_client, auth_headers):
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {"content": '{"status":"ok"}'},
                        "finish_reason": "stop",
                    }
                ]
            },
        )
    )
    response = api_client.post("/api/admin/llm/test", headers=auth_headers)
    assert response.status_code == 200
    assert response.json()["success"] is True


@respx.mock
def test_resume_requires_initial_balance_match(api_client, auth_headers):
    respx.get("https://paper-api.alpaca.markets/v2/account").mock(
        return_value=httpx.Response(200, json=account_json("150000.00"))
    )
    response = api_client.post(
        "/api/admin/trading/resume",
        headers=auth_headers,
        json={"confirm": True},
    )
    assert response.status_code == 503
    assert "does not match" in response.json()["detail"]


@respx.mock
def test_resume_accepts_small_equity_drift(api_client, auth_headers):
    respx.get("https://paper-api.alpaca.markets/v2/account").mock(
        return_value=httpx.Response(200, json=account_json("100033.73"))
    )
    response = api_client.post(
        "/api/admin/trading/resume",
        headers=auth_headers,
        json={"confirm": True},
    )
    assert response.status_code == 200
    assert response.json()["trading_enabled"] is True


@respx.mock
def test_resume_and_pause(api_client, auth_headers, repositories):
    respx.get("https://paper-api.alpaca.markets/v2/account").mock(
        return_value=httpx.Response(200, json=account_json())
    )
    resumed = api_client.post(
        "/api/admin/trading/resume",
        headers=auth_headers,
        json={"confirm": True},
    )
    assert resumed.status_code == 200
    assert resumed.json()["trading_enabled"] is True

    paused = api_client.post("/api/admin/trading/pause", headers=auth_headers)
    assert paused.status_code == 200
    row = api_client.get("/api/config/trading", headers=auth_headers).json()
    assert row["trading_enabled"] is False


def test_resume_requires_confirmation(api_client, auth_headers):
    response = api_client.post(
        "/api/admin/trading/resume",
        headers=auth_headers,
        json={"confirm": False},
    )
    assert response.status_code == 422


def test_unhandled_errors_do_not_expose_details(api_client, auth_headers, monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("sensitive internal detail")

    monkeypatch.setattr(FakeD1, "prepare", boom)
    response = api_client.get("/api/config/trading", headers=auth_headers)
    assert response.status_code == 500
    assert "sensitive internal detail" not in response.text
