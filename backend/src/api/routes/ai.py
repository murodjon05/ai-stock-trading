from __future__ import annotations

from collections import defaultdict

from fastapi import APIRouter, Query, Request

from api.deps import get_repositories
from api.formatting import decision_to_dict, run_to_dict
from core.errors import NotFoundError
from core.validation import normalize_symbol

router = APIRouter(prefix="/ai", tags=["ai"])


@router.get("/runs")
async def runs(
    request: Request,
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    status: str | None = None,
) -> dict:
    repositories = get_repositories(request)
    rows = await repositories.runs.list(limit=limit, offset=offset, status=status)
    run_ids = [str(row["id"]) for row in rows]
    decisions = await repositories.decisions.list_by_run_ids(run_ids)
    orders = await repositories.orders.list_by_run_ids(run_ids)
    grouped_decisions: dict[str, list] = defaultdict(list)
    grouped_orders: dict[str, list] = defaultdict(list)
    for decision in decisions:
        grouped_decisions[str(decision.get("run_id"))].append(decision)
    for order in orders:
        grouped_orders[str(order.get("run_id"))].append(order)
    return {
        "runs": [
            run_to_dict(
                row,
                decisions=grouped_decisions.get(str(row["id"]), []),
                orders=grouped_orders.get(str(row["id"]), []),
            )
            for row in rows
        ],
        "count": len(rows),
        "limit": limit,
        "offset": offset,
    }


@router.get("/runs/{run_id}")
async def run_detail(request: Request, run_id: str) -> dict:
    repositories = get_repositories(request)
    row = await repositories.runs.get(run_id)
    if row is None:
        raise NotFoundError("The AI run was not found.")
    decisions = await repositories.decisions.list_by_run(run_id)
    orders = await repositories.orders.list_by_run(run_id)
    return run_to_dict(row, decisions=decisions, orders=orders, include_context=True)


@router.get("/decisions")
async def decisions(
    request: Request,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    symbol: str | None = None,
    action: str | None = Query(default=None, pattern="^(BUY|SELL|HOLD|buy|sell|hold)$"),
    run_id: str | None = None,
) -> dict:
    repositories = get_repositories(request)
    rows = await repositories.decisions.list(
        limit=limit,
        offset=offset,
        symbol=normalize_symbol(symbol) if symbol else None,
        action=action.upper() if action else None,
        run_id=run_id,
    )
    return {
        "decisions": [decision_to_dict(row) for row in rows],
        "count": len(rows),
        "limit": limit,
        "offset": offset,
    }
