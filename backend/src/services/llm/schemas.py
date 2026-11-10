from __future__ import annotations

import json
import re
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from core.validation import normalize_symbol


class LlmTradeDecision(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    symbol: str
    action: Literal["BUY", "SELL", "HOLD"]
    notional_usd: Decimal = Field(default=Decimal("0"), ge=0)
    confidence: float = Field(ge=0, le=1)
    summary: str = Field(min_length=1, max_length=1200)
    bullish_factors: list[str] = Field(default_factory=list, max_length=12)
    bearish_factors: list[str] = Field(default_factory=list, max_length=12)
    risks: list[str] = Field(default_factory=list, max_length=12)

    @field_validator("symbol")
    @classmethod
    def _symbol(cls, value: str) -> str:
        return normalize_symbol(value)

    @field_validator("action", mode="before")
    @classmethod
    def _action(cls, value: str) -> str:
        text = str(value or "").strip().upper()
        if text not in {"BUY", "SELL", "HOLD"}:
            raise ValueError("action must be BUY, SELL or HOLD")
        return text

    @field_validator("bullish_factors", "bearish_factors", "risks")
    @classmethod
    def _factors(cls, values: list[str]) -> list[str]:
        cleaned = []
        for value in values:
            text = str(value).strip()
            if text:
                cleaned.append(text[:500])
        return cleaned

    @model_validator(mode="after")
    def _notional_rules(self) -> LlmTradeDecision:
        if self.action in {"BUY", "SELL"} and self.notional_usd <= 0:
            raise ValueError(f"{self.action} decisions require notional_usd > 0")
        if self.action == "HOLD" and self.notional_usd != 0:
            raise ValueError("HOLD decisions must use notional_usd = 0")
        return self


class LlmAnalysis(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    market_assessment: str = Field(min_length=1, max_length=2000)
    portfolio_assessment: str = Field(min_length=1, max_length=2000)
    decisions: list[LlmTradeDecision] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def _unique_symbols(self) -> LlmAnalysis:
        symbols = [decision.symbol for decision in self.decisions]
        if len(symbols) != len(set(symbols)):
            raise ValueError("Each symbol may appear only once in decisions")
        actions = {decision.symbol: decision.action for decision in self.decisions}
        for symbol, action in actions.items():
            if action not in {"BUY", "SELL", "HOLD"}:
                raise ValueError(f"Invalid action for {symbol}")
        return self


_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def parse_llm_analysis(content: str) -> LlmAnalysis:
    if not content or not content.strip():
        raise ValueError("The model returned an empty response")
    text = content.strip()
    text = _FENCE_RE.sub("", text).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("The model response did not contain a JSON object")
    payload = text[start : end + 1]
    try:
        parsed = json.loads(payload)
    except json.JSONDecodeError as exc:
        raise ValueError("The model response was not valid JSON") from exc
    if not isinstance(parsed, dict):
        raise ValueError("The model response must be a JSON object")
    return LlmAnalysis.model_validate(parsed)
