from __future__ import annotations

from typing import Any, Protocol

from core.serialization import row_to_dict


class D1Binding(Protocol):
    def prepare(self, query: str) -> Any: ...


def _bind(statement: Any, params: tuple[Any, ...]) -> Any:
    if params:
        return statement.bind(*params)
    return statement


def _result_meta(result: Any) -> tuple[int, int]:
    meta = getattr(result, "meta", None)
    if meta is None and isinstance(result, dict):
        meta = result.get("meta")
    changes = 0
    last_row_id = 0
    if meta is not None:
        changes = int(getattr(meta, "changes", None) or _map_get(meta, "changes") or 0)
        last_row_id = int(getattr(meta, "last_row_id", None) or _map_get(meta, "last_row_id") or 0)
    return changes, last_row_id


def _map_get(value: Any, key: str) -> Any:
    try:
        return value[key]
    except (TypeError, KeyError, IndexError):
        return None


def is_unique_violation(exc: BaseException) -> bool:
    message = str(exc).lower()
    return (
        "unique constraint failed" in message
        or "unique constraint" in message
        or "primary key constraint" in message
    )


class Database:
    """Thin async wrapper around the D1 binding.

    All repository queries are parameterized.
    """

    def __init__(self, binding: D1Binding):
        self._binding = binding

    @property
    def raw(self) -> D1Binding:
        return self._binding

    async def execute(self, query: str, params: tuple[Any, ...] = ()) -> tuple[int, int]:
        statement = _bind(self._binding.prepare(query), params)
        result = await statement.run()
        return _result_meta(result)

    async def fetch_one(self, query: str, params: tuple[Any, ...] = ()) -> dict[str, Any] | None:
        statement = _bind(self._binding.prepare(query), params)
        row = await statement.first()
        return row_to_dict(row)

    async def fetch_all(self, query: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        statement = _bind(self._binding.prepare(query), params)
        result = await statement.all()
        rows = getattr(result, "results", None)
        if rows is None and isinstance(result, dict):
            rows = result.get("results")
        if rows is None:
            return []
        normalized: list[dict[str, Any]] = []
        for row in rows:
            converted = row_to_dict(row)
            if converted is not None:
                normalized.append(converted)
        return normalized

    async def scalar(self, query: str, params: tuple[Any, ...] = ()) -> Any:
        row = await self.fetch_one(query, params)
        if not row:
            return None
        return next(iter(row.values()))
