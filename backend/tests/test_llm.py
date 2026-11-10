from __future__ import annotations

import json

import httpx
import pytest
import respx
from pydantic import ValidationError

from core.errors import LlmProviderError, LlmResponseError, ValidationAppError
from core.validation import validate_llm_base_url
from models.config import LlmConfig
from services.llm.client import OpenAICompatibleClient
from services.llm.schemas import parse_llm_analysis


def valid_payload() -> dict:
    return {
        "market_assessment": "Cautiously constructive.",
        "portfolio_assessment": "Cash is available and exposure is moderate.",
        "decisions": [
            {
                "symbol": "AAPL",
                "action": "BUY",
                "notional_usd": 500,
                "confidence": 0.78,
                "summary": "Momentum and volume are improving.",
                "bullish_factors": ["Positive momentum"],
                "bearish_factors": ["Volatility"],
                "risks": ["Broad market correction"],
            },
            {
                "symbol": "MSFT",
                "action": "HOLD",
                "notional_usd": 0,
                "confidence": 0.6,
                "summary": "No action needed.",
            },
        ],
    }


def test_parse_buy_sell_hold():
    payload = valid_payload()
    payload["decisions"].append(
        {
            "symbol": "NVDA",
            "action": "SELL",
            "notional_usd": 250,
            "confidence": 0.7,
            "summary": "Trim the position.",
        }
    )
    analysis = parse_llm_analysis(json.dumps(payload))
    assert [item.action for item in analysis.decisions] == ["BUY", "HOLD", "SELL"]
    assert analysis.decisions[0].notional_usd == 500


def test_parse_rejects_duplicate_symbols():
    payload = valid_payload()
    payload["decisions"].append(payload["decisions"][0])
    with pytest.raises(ValidationError):
        parse_llm_analysis(json.dumps(payload))


def test_parse_rejects_buy_with_zero_notional():
    payload = valid_payload()
    payload["decisions"][0]["notional_usd"] = 0
    with pytest.raises(ValidationError):
        parse_llm_analysis(json.dumps(payload))


def test_parse_rejects_hold_with_notional():
    payload = valid_payload()
    payload["decisions"][1]["notional_usd"] = 100
    with pytest.raises(ValidationError):
        parse_llm_analysis(json.dumps(payload))


def test_parse_handles_fenced_json():
    analysis = parse_llm_analysis(f"```json\n{json.dumps(valid_payload())}\n```")
    assert analysis.market_assessment


def test_parse_rejects_malformed_response():
    with pytest.raises(ValueError):
        parse_llm_analysis("I think you should buy Apple.")


@pytest.mark.parametrize(
    "url",
    [
        "http://api.openai.com/v1",
        "https://localhost/v1",
        "https://127.0.0.1/v1",
        "https://10.0.0.5/v1",
        "https://169.254.169.254/latest",
        "https://user:pass@api.openai.com/v1",
    ],
)
def test_base_url_rejects_unsafe_destinations(url):
    with pytest.raises(ValidationAppError):
        validate_llm_base_url(url)


def llm_config(**overrides) -> LlmConfig:
    data = {
        "provider_id": "deepseek",
        "base_url": "https://api.deepseek.com/v1",
        "model_id": "deepseek-chat",
        "display_name": "DeepSeek",
        "api_key_secret_name": "DEEPSEEK_API_KEY",
        "temperature": 0.2,
        "max_output_tokens": 1000,
        "timeout_seconds": 30,
        "is_active": True,
    }
    data.update(overrides)
    return LlmConfig.model_validate(data)


@respx.mock
def test_client_parses_openai_compatible_response():
    route = respx.post("https://api.deepseek.com/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={
                "model": "deepseek-chat",
                "choices": [
                    {
                        "message": {"content": json.dumps(valid_payload())},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"total_tokens": 100},
            },
        )
    )
    client = OpenAICompatibleClient(llm_config(), "secret", max_attempts=1)
    analysis, completion = client.complete_json([{"role": "user", "content": "analyze"}])
    assert route.called
    assert analysis.decisions[0].symbol == "AAPL"
    assert completion.model == "deepseek-chat"


@respx.mock
def test_client_fails_on_invalid_json_response():
    respx.post("https://api.deepseek.com/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {"content": "not json"},
                        "finish_reason": "stop",
                    }
                ]
            },
        )
    )
    client = OpenAICompatibleClient(llm_config(), "secret", max_attempts=1)
    with pytest.raises(LlmResponseError):
        client.complete_json([{"role": "user", "content": "analyze"}])


@respx.mock
def test_client_limits_retries_and_does_not_fallback():
    route = respx.post("https://api.deepseek.com/v1/chat/completions").mock(
        return_value=httpx.Response(500, json={"error": {"message": "server down"}})
    )
    client = OpenAICompatibleClient(llm_config(), "secret", max_attempts=2)
    with pytest.raises(LlmProviderError):
        client.complete(messages=[{"role": "user", "content": "analyze"}])
    assert route.call_count == 2
