from __future__ import annotations

import sqlite3
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

MIGRATIONS_PATH = Path(__file__).resolve().parents[1] / "migrations"


class FakeMeta:
    def __init__(self, changes: int, last_row_id: int):
        self.changes = changes
        self.last_row_id = last_row_id


class FakeD1Result:
    def __init__(self, results: list[dict], changes: int, last_row_id: int):
        self.results = results
        self.meta = FakeMeta(changes, last_row_id)


class FakePreparedStatement:
    def __init__(self, db: FakeD1, query: str, params: tuple[Any, ...] = ()):
        self.db = db
        self.query = query
        self.params = params

    def bind(self, *params: Any) -> FakePreparedStatement:
        return FakePreparedStatement(self.db, self.query, params)

    def _execute(self):
        cursor = self.db.connection.execute(self.query, self.params)
        self.db.connection.commit()
        rows = [dict(row) for row in cursor.fetchall()]
        changes = cursor.rowcount if cursor.rowcount and cursor.rowcount > 0 else 0
        return rows, changes, cursor.lastrowid or 0

    async def run(self) -> FakeD1Result:
        rows, changes, last_row_id = self._execute()
        return FakeD1Result(rows, changes, last_row_id)

    async def all(self) -> FakeD1Result:
        return await self.run()

    async def first(self, column: str | None = None):
        rows, _, _ = self._execute()
        if not rows:
            return None
        row = rows[0]
        if column:
            return row.get(column)
        return row

    async def raw(self, columnNames: bool = False):  # noqa: N803
        rows, _, _ = self._execute()
        return [[*row.values()] for row in rows]


class FakeD1:
    def __init__(self):
        self.connection = sqlite3.connect(":memory:", check_same_thread=False)
        self.connection.row_factory = sqlite3.Row
        self.connection.execute("PRAGMA foreign_keys = ON")
        for migration in sorted(MIGRATIONS_PATH.glob("*.sql")):
            self.connection.executescript(migration.read_text())

    def prepare(self, query: str) -> FakePreparedStatement:
        return FakePreparedStatement(self, query)


@pytest.fixture()
def fake_d1() -> FakeD1:
    return FakeD1()


@pytest.fixture()
def fake_env(fake_d1: FakeD1) -> SimpleNamespace:
    return SimpleNamespace(
        DB=fake_d1,
        API_AUTH_TOKEN="test-api-token",
        ALPACA_API_KEY="paper-key",
        ALPACA_SECRET_KEY="paper-secret",
        OPENAI_API_KEY="test-openai-key",
        DEEPSEEK_API_KEY="test-deepseek-key",
        OPENROUTER_API_KEY="test-openrouter-key",
        ZAI_API_KEY="",
        CUSTOM_LLM_API_KEY="",
        FRONTEND_ORIGINS="http://localhost:5173",
        ENVIRONMENT="development",
    )


@pytest.fixture()
def repositories(fake_env: SimpleNamespace):
    from db.repositories import Repositories

    return Repositories(fake_env.DB)


@pytest.fixture()
def api_client(fake_env: SimpleNamespace):
    from fastapi.testclient import TestClient

    from app import app

    app.state.env = fake_env
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client
    app.state.env = None


@pytest.fixture()
def auth_headers() -> dict[str, str]:
    return {"X-API-Key": "test-api-token"}
