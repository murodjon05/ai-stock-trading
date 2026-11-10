from __future__ import annotations

from fastapi import APIRouter, Query, Request

from api.deps import get_alpaca, get_repositories
from api.formatting import account_to_dict, order_to_dict, position_to_dict
from core.validation import normalize_symbol
from models.config import TradingConfig
from services.trading.orders import PaperOrderService

router = APIRouter(prefix="/portfolio", tags=["portfolio"])


async def _trading_config(request: Request) -> TradingConfig | None:
    row = await get_repositories(request).trading_config.get_row()
    return TradingConfig.from_row(row) if row else None


@router.get("/account")
async def account(request: Request) -> dict:
    alpaca = get_alpaca(request)
    config = await _trading_config(request)
    account_data = alpaca.verify_paper_account()
    payload = account_to_dict(
        account_data,
        initial_equity=config.initial_equity_usd if config else None,
    )
    payload["source"] = "live"
    payload["endpoint"] = "paper-api.alpaca.markets"
    return payload


@router.get("/positions")
async def positions(request: Request) -> dict:
    alpaca = get_alpaca(request)
    config = await _trading_config(request)
    account_data = alpaca.verify_paper_account()
    rows = alpaca.get_positions()
    company_names: dict[str, str | None] = {}
    for position in rows:
        company_names[position.symbol] = alpaca.get_asset_name(position.symbol)
    return {
        "positions": [
            position_to_dict(
                position,
                equity=account_data.equity,
                company_name=company_names.get(position.symbol),
            )
            for position in rows
        ],
        "count": len(rows),
        "equity": float(account_data.equity),
        "initial_equity": float(config.initial_equity_usd) if config else None,
    }


async def _reconcile_quietly(repositories, alpaca) -> None:
    try:
        service = PaperOrderService(repositories, alpaca)
        await service.reconcile_open_orders(limit=50)
    except Exception:
        pass


@router.get("/orders")
async def orders(
    request: Request,
    symbol: str | None = None,
    side: str | None = Query(default=None, pattern="^(buy|sell|BUY|SELL)$"),
    status: str | None = None,
    start: str | None = None,
    end: str | None = None,
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> dict:
    repositories = get_repositories(request)
    alpaca = get_alpaca(request)
    await _reconcile_quietly(repositories, alpaca)
    normalized_symbol = normalize_symbol(symbol) if symbol else None
    normalized_side = side.lower() if side else None
    rows = await repositories.orders.list(
        limit=limit,
        offset=offset,
        symbol=normalized_symbol,
        side=normalized_side,
        status=status,
        start=start,
        end=end,
    )
    return {
        "orders": [order_to_dict(row) for row in rows],
        "count": len(rows),
        "limit": limit,
        "offset": offset,
    }


@router.get("/trades")
async def trades(
    request: Request,
    symbol: str | None = None,
    side: str | None = Query(default=None, pattern="^(buy|sell|BUY|SELL)$"),
    start: str | None = None,
    end: str | None = None,
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> dict:
    repositories = get_repositories(request)
    alpaca = get_alpaca(request)
    await _reconcile_quietly(repositories, alpaca)
    rows = await repositories.orders.list(
        limit=limit,
        offset=offset,
        symbol=normalize_symbol(symbol) if symbol else None,
        side=side.lower() if side else None,
        status="filled",
        start=start,
        end=end,
    )
    return {
        "trades": [order_to_dict(row) for row in rows],
        "count": len(rows),
        "limit": limit,
        "offset": offset,
    }
