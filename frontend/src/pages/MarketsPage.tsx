import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDownRight,
  ArrowUpRight,
  CandlestickChart,
  Clock3,
  RefreshCw,
} from 'lucide-react'
import { useQuotes, useSummary, useTradingConfig } from '../api/queries'
import type { Quote } from '../api/types'
import {
  EmptyState,
  ErrorState,
  LoadingPanel,
  PageHeader,
  Panel,
  StatusPill,
} from '../components/ui'
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPercent,
  formatShortDateTime,
} from '../lib/format'

export function MarketsPage() {
  const config = useTradingConfig()
  const summary = useSummary()
  const watchlist = config.data?.watchlist ?? []
  const quotes = useQuotes(watchlist)
  const trading = summary.data?.trading

  const quoteMap = useMemo(() => {
    const map = new Map<string, Quote>()
    for (const quote of quotes.data?.quotes ?? []) {
      map.set(quote.symbol, quote)
    }
    return map
  }, [quotes.data])

  const sortedQuotes = useMemo(
    () =>
      [...(quotes.data?.quotes ?? [])].sort(
        (left, right) => right.change_percentage - left.change_percentage,
      ),
    [quotes.data],
  )

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Market intelligence"
        title="Markets"
        description="The AI watchlist, real-time IEX quotes and routes into each symbol's decision history."
        actions={
          <StatusPill tone="info">
            <CandlestickChart size={13} /> IEX feed
          </StatusPill>
        }
      />

      <div className="market-summary-grid">
        <Panel className="market-index-card" title="Watchlist breadth">
          {quotes.isLoading ? (
            <p className="muted">Computing breadth…</p>
          ) : (
            <>
              <div className="breadth-numbers">
                <div>
                  <strong className="positive">
                    {sortedQuotes.filter((quote) => quote.change_percentage > 0).length}
                  </strong>
                  <span>advancing</span>
                </div>
                <div>
                  <strong>
                    {sortedQuotes.filter((quote) => quote.change_percentage === 0).length}
                  </strong>
                  <span>unchanged</span>
                </div>
                <div>
                  <strong className="negative">
                    {sortedQuotes.filter((quote) => quote.change_percentage < 0).length}
                  </strong>
                  <span>declining</span>
                </div>
              </div>
              <div className="breadth-bar" aria-hidden="true">
                {sortedQuotes.map((quote) => (
                  <span
                    key={quote.symbol}
                    className={
                      quote.change_percentage >= 0
                        ? 'breadth-bar__positive'
                        : 'breadth-bar__negative'
                    }
                    style={{ flex: 1 }}
                  />
                ))}
              </div>
            </>
          )}
        </Panel>
        <Panel className="market-index-card" title="Strongest / weakest">
          {quotes.isLoading ? (
            <p className="muted">Loading movers…</p>
          ) : sortedQuotes.length ? (
            <div className="movers">
              <div>
                <span>Top mover</span>
                <strong>
                  {sortedQuotes[0].symbol}{' '}
                  <em className="positive">
                    {formatPercent(sortedQuotes[0].change_percentage)}
                  </em>
                </strong>
              </div>
              <div>
                <span>Weakest</span>
                <strong>
                  {sortedQuotes[sortedQuotes.length - 1].symbol}{' '}
                  <em className="negative">
                    {formatPercent(
                      sortedQuotes[sortedQuotes.length - 1].change_percentage,
                    )}
                  </em>
                </strong>
              </div>
            </div>
          ) : (
            <p className="muted">No quote data available.</p>
          )}
        </Panel>
        <Panel className="market-index-card" title="Decision interval">
          <div className="interval-display">
            <strong>{config.data?.decision_interval_hours ?? '—'}h</strong>
            <span>
              The Cron trigger wakes every 30 minutes; trades only occur after the configured
              interval and market-open checks.
            </span>
          </div>
        </Panel>
        <Panel className="market-index-card" title="Market session" subtitle="Times in Tashkent (UZT).">
          <div className="session-card">
            <div className="session-card__state">
              <span
                className={`session-card__dot ${
                  trading?.market_open ? 'is-open' : 'is-closed'
                }`}
              />
              <strong>
                {trading?.market_status === 'open'
                  ? 'Market open'
                  : trading?.market_status === 'closed'
                    ? 'Market closed'
                    : 'Status unknown'}
              </strong>
            </div>
            <div className="session-card__rows">
              <div>
                <span>Next open</span>
                <strong>{formatDateTime(trading?.next_open)}</strong>
              </div>
              <div>
                <span>Next close</span>
                <strong>{formatDateTime(trading?.next_close)}</strong>
              </div>
              <div>
                <span>Next AI cycle</span>
                <strong>{formatDateTime(trading?.next_run_at)}</strong>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <Panel
        title="Watchlist"
        subtitle="Quotes sourced from Alpaca's IEX feed. Select a symbol for candles, position details and AI decisions."
        action={
          <button
            type="button"
            className="button button--small button--ghost"
            onClick={() => void quotes.refetch()}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        }
      >
        {config.isLoading || quotes.isLoading ? (
          <div className="quote-grid">
            {Array.from({ length: 6 }).map((_, index) => (
              <LoadingPanel key={index} rows={3} label="Loading market quote" />
            ))}
          </div>
        ) : config.isError || quotes.isError ? (
          <ErrorState
            title="Market data unavailable"
            message={config.error?.message ?? quotes.error?.message}
            onRetry={() => {
              void config.refetch()
              void quotes.refetch()
            }}
          />
        ) : watchlist.length === 0 ? (
          <EmptyState
            title="Watchlist is empty"
            message="Add symbols to trading_config.watchlist in D1 to populate the market workspace."
          />
        ) : (
          <div className="quote-grid">
            {watchlist.map((symbol) => {
              const quote = quoteMap.get(symbol)
              const positive = (quote?.change_percentage ?? 0) >= 0
              const range =
                quote && quote.high > quote.low
                  ? ((quote.price - quote.low) / (quote.high - quote.low)) * 100
                  : 0
              return (
                <Link key={symbol} to={`/stock/${symbol}`} className="quote-card">
                  <div className="quote-card__top">
                    <div>
                      <strong>{symbol}</strong>
                      <span>US equity</span>
                    </div>
                    {quote ? (
                      <StatusPill tone={positive ? 'positive' : 'negative'} dot={false}>
                        {positive ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                        {formatPercent(quote.change_percentage)}
                      </StatusPill>
                    ) : (
                      <StatusPill tone="warning">No quote</StatusPill>
                    )}
                  </div>
                  {quote ? (
                    <>
                      <div className="quote-card__price">{formatMoney(quote.price)}</div>
                      <div className="quote-card__change">
                        {quote.change >= 0 ? '+' : '−'}
                        {formatMoney(Math.abs(quote.change))} today
                      </div>
                      <div className="quote-card__meta">
                        <span>Open {formatMoney(quote.open)}</span>
                        <span>Prev {formatMoney(quote.previous_close)}</span>
                      </div>
                      <div className="quote-card__meta">
                        <span>
                          H {formatMoney(quote.high)} · L {formatMoney(quote.low)}
                        </span>
                        <span>Vol {formatNumber(quote.volume, { compact: true })}</span>
                      </div>
                      <div className="day-range">
                        <span className="day-range__track">
                          <span style={{ width: `${Math.max(0, Math.min(100, range))}%` }} />
                        </span>
                        <span className="day-range__labels">
                          <small>{formatMoney(quote.low)}</small>
                          <small>{formatMoney(quote.high)}</small>
                        </span>
                      </div>
                      <div className="quote-card__footer">
                        <span>
                          <Clock3 size={12} />{' '}
                          {formatShortDateTime(quote.timestamp)}
                        </span>
                        <span>Open chart <ArrowUpRight size={12} /></span>
                      </div>
                    </>
                  ) : (
                    <div className="quote-card__empty">No market snapshot available.</div>
                  )}
                </Link>
              )
            })}
          </div>
        )}
      </Panel>
    </div>
  )
}
