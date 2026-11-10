import ipaddress
import re
from urllib.parse import urlsplit, urlunsplit

from core.errors import ValidationAppError

SYMBOL_PATTERN = re.compile(r"^[A-Z][A-Z0-9.\-]{0,9}$")
PROVIDER_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_\-]{0,31}$")

ALLOWED_SECRET_NAMES = frozenset(
    {
        "OPENAI_API_KEY",
        "DEEPSEEK_API_KEY",
        "OPENROUTER_API_KEY",
        "ZAI_API_KEY",
        "CUSTOM_LLM_API_KEY",
    }
)

BLOCKED_HOST_SUFFIXES = (
    ".localhost",
    ".local",
    ".internal",
    ".home.arpa",
    ".lan",
)

BLOCKED_HOSTNAMES = frozenset(
    {
        "localhost",
        "metadata.google.internal",
        "metadata",
        "instance-data",
    }
)


def normalize_symbol(value: str) -> str:
    symbol = (value or "").strip().upper()
    if not SYMBOL_PATTERN.fullmatch(symbol):
        raise ValidationAppError("Invalid stock symbol.")
    return symbol


def normalize_provider_id(value: str) -> str:
    provider = (value or "").strip().lower()
    if not PROVIDER_PATTERN.fullmatch(provider):
        raise ValidationAppError("Invalid provider id.")
    return provider


def validate_secret_name(value: str) -> str:
    if value not in ALLOWED_SECRET_NAMES:
        raise ValidationAppError(
            "api_key_secret_name must be one of the approved Worker Secret names."
        )
    return value


def _is_private_ip(host: str) -> bool:
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return False
    return (
        address.is_private
        or address.is_loopback
        or address.is_link_local
        or address.is_multicast
        or address.is_reserved
        or address.is_unspecified
    )


def validate_llm_base_url(value: str) -> str:
    raw = (value or "").strip()
    if not raw:
        raise ValidationAppError("Base URL is required.")
    parsed = urlsplit(raw)
    if parsed.scheme.lower() != "https":
        raise ValidationAppError("LLM base URL must use HTTPS.")
    if not parsed.hostname:
        raise ValidationAppError("LLM base URL is invalid.")
    if parsed.username or parsed.password:
        raise ValidationAppError("URLs containing credentials are not allowed.")
    if parsed.query or parsed.fragment:
        raise ValidationAppError("LLM base URL must not contain a query string or fragment.")

    host = parsed.hostname.lower().rstrip(".")
    if host in BLOCKED_HOSTNAMES or host.endswith(BLOCKED_HOST_SUFFIXES):
        raise ValidationAppError("Private or local LLM destinations are not allowed.")
    if _is_private_ip(host):
        raise ValidationAppError("Private or local LLM destinations are not allowed.")

    path = parsed.path.rstrip("/")
    if not path:
        path = ""
    return urlunsplit(("https", parsed.netloc.lower(), path, "", ""))


def chat_completions_url(base_url: str) -> str:
    normalized = validate_llm_base_url(base_url)
    if normalized.endswith("/chat/completions"):
        return normalized
    return f"{normalized}/chat/completions"


def parse_bool(value: object, default: bool = False) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    return str(value).strip().lower() in {"1", "true", "yes", "on"}
