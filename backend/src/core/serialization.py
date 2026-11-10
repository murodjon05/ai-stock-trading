import json
from decimal import Decimal, InvalidOperation
from typing import Any


def decimal_value(value: Any, default: str = "0") -> Decimal:
    if value is None or value == "":
        return Decimal(default)
    try:
        return Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return Decimal(default)


def decimal_str(value: Decimal | None, places: str = "0.01") -> str:
    if value is None:
        return "0.00"
    quantum = Decimal(places)
    return format(value.quantize(quantum), "f")


def decimal_float(value: Any, default: float = 0.0) -> float:
    try:
        return float(Decimal(str(value)))
    except (InvalidOperation, TypeError, ValueError):
        return default


def json_dumps(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False, default=str)


def json_loads(value: Any, fallback: Any) -> Any:
    if value is None or value == "":
        return fallback
    if isinstance(value, (dict, list)):
        return value
    try:
        parsed = json.loads(value)
    except (TypeError, ValueError):
        return fallback
    return parsed


def json_list(value: Any) -> list[Any]:
    parsed = json_loads(value, [])
    return parsed if isinstance(parsed, list) else []


def json_dict(value: Any) -> dict[str, Any]:
    parsed = json_loads(value, {})
    return parsed if isinstance(parsed, dict) else {}


def row_to_dict(row: Any) -> dict[str, Any] | None:
    if row is None:
        return None
    if isinstance(row, dict):
        return row
    to_py = getattr(row, "to_py", None)
    if callable(to_py):
        converted = to_py()
        if isinstance(converted, dict):
            return converted
    try:
        return dict(row)
    except (TypeError, ValueError):
        keys = getattr(row, "keys", None)
        if callable(keys):
            return {key: getattr(row, key) for key in keys()}
        return None
