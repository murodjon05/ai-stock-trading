from __future__ import annotations

from typing import Any

from core.errors import LlmConfigurationError
from core.secrets import provider_secret_configured, resolve_provider_secret
from core.validation import ALLOWED_SECRET_NAMES
from models.config import LlmConfig


class LlmConfigService:
    """Loads the active model configuration from D1 on every use.

    Deliberately does not cache the active LLM configuration in module globals.
    """

    def __init__(self, env: Any, repositories: Any):
        self.env = env
        self.repositories = repositories

    async def load_active(self, *, require_secret: bool = True) -> LlmConfig:
        row = await self.repositories.llm_config.get_active_row()
        if not row:
            raise LlmConfigurationError(
                "No active LLM configuration is available. Update llm_config in D1."
            )
        try:
            config = LlmConfig.from_row(row)
        except Exception as exc:
            raise LlmConfigurationError(
                "The active LLM configuration is invalid. Check llm_config in D1."
            ) from exc
        if config.api_key_secret_name not in ALLOWED_SECRET_NAMES:
            raise LlmConfigurationError("The LLM credential alias is not allowed.")
        if require_secret:
            resolve_provider_secret(self.env, config.api_key_secret_name)
        return config

    def api_key(self, config: LlmConfig) -> str:
        return resolve_provider_secret(self.env, config.api_key_secret_name)

    def credential_configured(self, config: LlmConfig) -> bool:
        return provider_secret_configured(self.env, config.api_key_secret_name)
