from __future__ import annotations

from typing import Any

from models.config import LlmConfig


def uses_completion_token_parameter(config: LlmConfig) -> bool:
    if config.provider_id != "openai":
        return False
    model = config.model_id.lower()
    return model.startswith(("o1", "o3", "o4", "gpt-5", "gpt-6"))


def build_chat_payload(config: LlmConfig, messages: list[dict[str, str]]) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "model": config.model_id,
        "messages": messages,
    }
    if uses_completion_token_parameter(config):
        payload["max_completion_tokens"] = config.max_output_tokens
    else:
        payload["max_tokens"] = config.max_output_tokens
        payload["temperature"] = config.temperature
    return payload


def build_headers(config: LlmConfig, api_key: str) -> dict[str, str]:
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    if config.provider_id == "openrouter":
        headers["HTTP-Referer"] = "https://github.com/ai-stock-trading"
        headers["X-Title"] = "AI Stock Trading"
    return headers


def provider_error_message(payload: Any, fallback: str) -> str:
    if isinstance(payload, dict):
        error = payload.get("error")
        if isinstance(error, dict):
            message = error.get("message")
            if message:
                return str(message)[:300]
        if isinstance(error, str):
            return error[:300]
        message = payload.get("message")
        if message:
            return str(message)[:300]
    return fallback[:300]
