class AppError(Exception):
    """Base error with a safe, client-facing message."""

    status_code = 500
    code = "internal_error"

    def __init__(self, message: str = "An unexpected error occurred.", *, code: str | None = None):
        super().__init__(message)
        self.message = message
        if code:
            self.code = code


class AuthenticationError(AppError):
    status_code = 401
    code = "unauthorized"


class AuthorizationError(AppError):
    status_code = 403
    code = "forbidden"


class NotFoundError(AppError):
    status_code = 404
    code = "not_found"


class ConflictError(AppError):
    status_code = 409
    code = "conflict"


class ValidationAppError(AppError):
    status_code = 422
    code = "validation_error"


class ConfigurationError(AppError):
    status_code = 503
    code = "configuration_error"


class AlpacaError(AppError):
    status_code = 502
    code = "alpaca_error"


class AlpacaAuthenticationError(AlpacaError):
    code = "alpaca_authentication_error"


class AlpacaOrderUncertainError(AlpacaError):
    """An order submission returned an uncertain result and must be reconciled."""

    code = "alpaca_order_uncertain"


class MarketDataError(AppError):
    status_code = 502
    code = "market_data_error"


class LlmConfigurationError(ConfigurationError):
    code = "llm_configuration_error"


class LlmProviderError(AppError):
    status_code = 502
    code = "llm_provider_error"


class LlmResponseError(AppError):
    status_code = 502
    code = "llm_response_error"


class RiskViolationError(AppError):
    status_code = 409
    code = "risk_violation"


class SkipCycle(Exception):
    """Raised when a cycle should end without submitting trades."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


class DuplicateRunError(Exception):
    pass
