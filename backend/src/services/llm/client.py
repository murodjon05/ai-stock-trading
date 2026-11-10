from __future__ import annotations

import json
import time
from dataclasses import dataclass
from typing import Any

import httpx

from core.errors import LlmProviderError, LlmResponseError
from core.validation import chat_completions_url
from models.config import LlmConfig
from services.llm.providers import build_chat_payload, build_headers, provider_error_message
from services.llm.schemas import LlmAnalysis, parse_llm_analysis


@dataclass(slots=True)
class LlmCompletion:
    content: str
    model: str | None
    usage: dict[str, Any]
    latency_ms: int
    finish_reason: str | None


class OpenAICompatibleClient:
    """Small OpenAI-compatible chat completion client.

    Uses the synchronous httpx transport supported by the Cloudflare Python
    Workers runtime. No model fallback is attempted.
    """

    def __init__(self, config: LlmConfig, api_key: str, *, max_attempts: int = 3):
        self.config = config
        self.api_key = api_key
        self.max_attempts = max_attempts

    def _post_once(
        self, url: str, headers: dict[str, str], payload: dict[str, Any]
    ) -> httpx.Response:
        timeout = httpx.Timeout(
            self.config.timeout_seconds,
            connect=min(10.0, float(self.config.timeout_seconds)),
        )
        with httpx.Client(
            timeout=timeout,
            follow_redirects=False,
            trust_env=False,
            headers=headers,
        ) as client:
            return client.post(url, json=payload)

    def _retry_delay(self, attempt: int, response: httpx.Response | None = None) -> float:
        if response is not None:
            retry_after = response.headers.get("retry-after")
            if retry_after:
                try:
                    return max(0.0, min(float(retry_after), 5.0))
                except ValueError:
                    pass
        return min(0.25 * (2**attempt), 2.0)

    def complete(self, messages: list[dict[str, str]]) -> LlmCompletion:
        url = chat_completions_url(self.config.base_url)
        headers = build_headers(self.config, self.api_key)
        payload = build_chat_payload(self.config, messages)
        started = time.monotonic()
        last_error: str | None = None

        for attempt in range(self.max_attempts):
            response: httpx.Response | None = None
            try:
                response = self._post_once(url, headers, payload)
            except (httpx.TimeoutException, httpx.NetworkError) as exc:
                last_error = exc.__class__.__name__
                if attempt + 1 < self.max_attempts:
                    _sleep(self._retry_delay(attempt))
                    continue
                raise LlmProviderError(
                    "The LLM provider could not be reached before the timeout."
                ) from exc
            except httpx.HTTPError as exc:
                raise LlmProviderError("The LLM request failed.") from exc

            if response.status_code == 429:
                if attempt + 1 < self.max_attempts:
                    _sleep(self._retry_delay(attempt, response))
                    continue
                raise LlmProviderError("The LLM provider rate limit was exceeded.")

            if 500 <= response.status_code < 600:
                last_error = f"http_{response.status_code}"
                if attempt + 1 < self.max_attempts:
                    _sleep(self._retry_delay(attempt, response))
                    continue
                raise LlmProviderError(
                    f"The LLM provider returned a server error ({response.status_code})."
                )

            if response.status_code in {401, 403}:
                raise LlmProviderError("The LLM provider rejected the configured credential.")

            if response.status_code >= 400:
                try:
                    error_payload = response.json()
                except ValueError:
                    error_payload = None
                detail = provider_error_message(
                    error_payload, f"The LLM provider returned HTTP {response.status_code}."
                )
                raise LlmProviderError(detail)

            if 300 <= response.status_code < 400:
                raise LlmProviderError("The LLM provider returned an unexpected redirect.")

            try:
                body = response.json()
            except ValueError as exc:
                raise LlmResponseError("The LLM provider returned a non-JSON response.") from exc

            content = self._extract_content(body)
            finish_reason = self._finish_reason(body)
            if finish_reason == "length":
                raise LlmResponseError(
                    "The model output was truncated before a complete decision was produced."
                )
            if not content.strip():
                raise LlmResponseError("The model returned an empty message.")
            latency_ms = int((time.monotonic() - started) * 1000)
            usage = body.get("usage") if isinstance(body, dict) else None
            return LlmCompletion(
                content=content,
                model=body.get("model") if isinstance(body, dict) else None,
                usage=usage if isinstance(usage, dict) else {},
                latency_ms=latency_ms,
                finish_reason=finish_reason,
            )

        raise LlmProviderError(
            f"The LLM request failed after retries ({last_error or 'unknown error'})."
        )

    def complete_json(self, messages: list[dict[str, str]]) -> tuple[LlmAnalysis, LlmCompletion]:
        completion = self.complete(messages)
        try:
            analysis = parse_llm_analysis(completion.content)
        except Exception as exc:
            raise LlmResponseError(
                "The model response did not match the required decision schema: "
                f"{self._safe_validation_summary(exc)}"
            ) from exc
        return analysis, completion

    @staticmethod
    def _safe_validation_summary(exc: Exception) -> str:
        text = str(exc).replace("\n", " ").strip()
        if len(text) > 300:
            text = text[:300]
        return text or "validation failed"

    @staticmethod
    def _extract_content(body: Any) -> str:
        if not isinstance(body, dict):
            raise LlmResponseError("The LLM provider returned an unexpected response shape.")
        choices = body.get("choices")
        if not isinstance(choices, list) or not choices:
            raise LlmResponseError("The LLM provider did not return a completion choice.")
        message = choices[0].get("message") if isinstance(choices[0], dict) else None
        if not isinstance(message, dict):
            raise LlmResponseError("The LLM response did not include a message.")
        content = message.get("content")
        if isinstance(content, str):
            return content
        if isinstance(content, list):
            parts: list[str] = []
            for part in content:
                if isinstance(part, dict) and isinstance(part.get("text"), str):
                    parts.append(part["text"])
                elif isinstance(part, str):
                    parts.append(part)
            return "".join(parts)
        return ""

    @staticmethod
    def _finish_reason(body: Any) -> str | None:
        try:
            value = body["choices"][0].get("finish_reason")
        except (KeyError, IndexError, TypeError):
            return None
        return str(value) if value is not None else None


def _sleep(seconds: float) -> None:
    try:
        time.sleep(seconds)
    except Exception:
        return


def connectivity_json_is_ok(content: str) -> bool:
    try:
        parsed = json.loads(content.strip())
    except (TypeError, ValueError):
        return False
    return isinstance(parsed, dict) and parsed.get("status") == "ok"
