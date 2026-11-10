import { useMemo, useState, type FormEvent } from 'react'
import { CalendarDays, Filter, Loader2, RotateCcw, ScrollText } from 'lucide-react'
import { useOrderFeed, useTrades, useTradingConfig } from '../api/queries'
import { OrderTable } from '../components/OrderTable'
import {
  ErrorState,
  LoadingPanel,
  PageHeader,
  Panel,
  StatusPill,
} from '../components/ui'
import type { OrderFilters } from '../api/types'
import { computeTradeStats } from '../lib/analytics'
import { formatMoney, formatPercent } from '../lib/format'

interface DraftFilters {
  symbol: string
  side: string
  status: string
  startDate: string
  endDate: string
}

const emptyDraft: DraftFilters = {
  symbol: '',
  side: '',
  status: '',
  startDate: '',
  endDate: '',
}

const statuses = [
  'filled',
  'new',
  'accepted',
  'partially_filled',
  'pending_new',
  'rejected',
  'canceled',
  'expired',
  'submit_failed',
  'submission_uncertain',
]

function toApplied(draft: DraftFilters): OrderFilters {
  return {
    symbol: draft.symbol.trim().toUpperCase() || undefined,
    side: draft.side || undefined,
    status: draft.status || undefined,
    start: draft.startDate ? `${draft.startDate}T00:00:00Z` : undefined,
    end: draft.endDate ? `${draft.endDate}T23:59:59Z` : undefined,
  }
}

export function OrdersPage() {
  const config = useTradingConfig()
  const [draft, setDraft] = useState<DraftFilters>(emptyDraft)
  const [applied, setApplied] = useState<OrderFilters>({})
  const orders = useOrderFeed(applied)
  const trades = useTrades()
  const loadedOrders = useMemo(
    () => orders.data?.pages.flatMap((page) => page.orders) ?? [],
    [orders.data],
  )
  const loadedStats = useMemo(() => computeTradeStats(loadedOrders), [loadedOrders])
  const filledStats = useMemo(
    () => computeTradeStats(trades.data?.trades ?? []),
    [trades.data],
  )
  const hasFilters = Object.values(applied).some(Boolean)
  const ordersPending = orders.isLoading
  const tradesPending = trades.isLoading

  const update = (key: keyof DraftFilters, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setApplied(toApplied(draft))
  }

  const reset = () => {
    setDraft(emptyDraft)
    setApplied({})
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Execution ledger"
        title="Trading history"
        description="Every order produced by the AI and risk engine, including pending, rejected and filled executions. All timestamps are shown in Tashkent (UZT)."
        actions={
          <StatusPill tone="info">
            <ScrollText size={13} /> {loadedOrders.length || '—'} loaded
          </StatusPill>
        }
      />

      <Panel title="Filters" subtitle="Narrow the execution ledger by instrument, side, status or date.">
        <form className="filter-bar" onSubmit={submit}>
          <label>
            <span>Symbol</span>
            <input
              list="watchlist-symbols"
              placeholder="All symbols"
              value={draft.symbol}
              onChange={(event) => update('symbol', event.target.value)}
            />
            <datalist id="watchlist-symbols">
              {(config.data?.watchlist ?? []).map((symbol) => (
                <option key={symbol} value={symbol} />
              ))}
            </datalist>
          </label>
          <label>
            <span>Side</span>
            <select value={draft.side} onChange={(event) => update('side', event.target.value)}>
              <option value="">Buy & sell</option>
              <option value="buy">Buy</option>
              <option value="sell">Sell</option>
            </select>
          </label>
          <label>
            <span>Status</span>
            <select
              value={draft.status}
              onChange={(event) => update('status', event.target.value)}
            >
              <option value="">All statuses</option>
              {statuses.map((status) => (
                <option key={status} value={status}>
                  {status.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>
              <CalendarDays size={12} /> From
            </span>
            <input
              type="date"
              value={draft.startDate}
              onChange={(event) => update('startDate', event.target.value)}
            />
          </label>
          <label>
            <span>
              <CalendarDays size={12} /> To
            </span>
            <input
              type="date"
              value={draft.endDate}
              onChange={(event) => update('endDate', event.target.value)}
            />
          </label>
          <div className="filter-bar__actions">
            <button type="submit" className="button button--primary">
              <Filter size={15} /> Apply filters
            </button>
            <button
              type="button"
              className="button button--ghost"
              onClick={reset}
              disabled={!hasFilters && Object.values(draft).every((value) => !value)}
            >
              <RotateCcw size={14} /> Reset
            </button>
          </div>
        </form>
      </Panel>

      <Panel
        title="Execution snapshot"
        subtitle="Loaded ledger plus realized performance from the latest 200 filled trades."
      >
        <div className="trade-summary-grid">
          <div>
            <span>Orders loaded</span>
            <strong>{ordersPending ? '…' : loadedOrders.length}</strong>
            <small>{hasFilters ? 'Matching current filters' : 'Entire loaded ledger'}</small>
          </div>
          <div>
            <span>Filled</span>
            <strong>{ordersPending ? '…' : loadedStats.filled}</strong>
            <small>
              {ordersPending
                ? 'Loading ledger'
                : loadedStats.fillRate === null
                  ? 'No orders loaded'
                  : `${formatPercent(loadedStats.fillRate, { signed: false, digits: 1 })} fill rate`}
            </small>
          </div>
          <div>
            <span>Realized P/L</span>
            <strong
              className={
                tradesPending
                  ? ''
                  : filledStats.realizedPl >= 0
                    ? 'positive'
                    : 'negative'
              }
            >
              {tradesPending
                ? '…'
                : formatMoney(filledStats.realizedPl, { signed: true })}
            </strong>
            <small>
              {trades.isError
                ? 'Trade endpoint unavailable'
                : `Last ${filledStats.filled} filled trades`}
            </small>
          </div>
          <div>
            <span>Win rate</span>
            <strong>
              {tradesPending
                ? '…'
                : filledStats.winRate === null
                  ? '—'
                  : formatPercent(filledStats.winRate, { signed: false, digits: 0 })}
            </strong>
            <small>
              {trades.isError
                ? 'No closed-trade sample'
                : `${filledStats.wins} wins · ${filledStats.losses} losses`}
            </small>
          </div>
          <div>
            <span>Buy notional</span>
            <strong>{ordersPending ? '…' : formatMoney(loadedStats.buyNotional)}</strong>
            <small>Filled purchases in loaded ledger</small>
          </div>
          <div>
            <span>Sell notional</span>
            <strong>{ordersPending ? '…' : formatMoney(loadedStats.sellNotional)}</strong>
            <small>Filled sales in loaded ledger</small>
          </div>
        </div>
      </Panel>

      <Panel
        title="Orders"
        subtitle={
          hasFilters
            ? 'Filtered D1 order history, reconciled with Alpaca for open executions.'
            : 'All D1 order history, reconciled with Alpaca for open executions.'
        }
        action={
          hasFilters && (
            <button type="button" className="text-link" onClick={reset}>
              Clear filters
            </button>
          )
        }
      >
        {orders.isLoading ? (
          <LoadingPanel rows={8} label="Loading orders" />
        ) : orders.isError ? (
          <ErrorState
            title="Order history unavailable"
            message={orders.error?.message}
            onRetry={() => orders.refetch()}
          />
        ) : (
          <>
            <OrderTable orders={loadedOrders} />
            {orders.hasNextPage && (
              <div className="load-more">
                <button
                  type="button"
                  className="button button--ghost"
                  onClick={() => void orders.fetchNextPage()}
                  disabled={orders.isFetchingNextPage}
                >
                  {orders.isFetchingNextPage ? (
                    <Loader2 size={15} className="spin" />
                  ) : (
                    <ScrollText size={15} />
                  )}
                  {orders.isFetchingNextPage ? 'Loading older orders' : 'Load older orders'}
                </button>
              </div>
            )}
          </>
        )}
      </Panel>
    </div>
  )
}
