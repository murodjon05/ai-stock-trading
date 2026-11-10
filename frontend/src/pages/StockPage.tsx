import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  CandlestickChart,
  CircleDollarSign,
  Clock3,
  Layers,
} from 'lucide-react'
import {
  useCandles,
  useDecisionsForSymbol,
  usePositions,
  useQuote,
} from '../api/queries'
import { DecisionCard } from '../components/DecisionCard'
import { PriceChart } from '../components/PriceChart'
import {
  EmptyState,
  ErrorState,
  LoadingPanel,
  PageHeader,
  Panel,
  StatusPill,
} from '../components/ui'
import { computeTechnicals } from '../lib/analytics'
import {
  formatMoney,
  formatNumber,
  formatPercent,
  formatQuantity,
  formatShortDateTime,
} from '../lib/format'

const timeframes = [
  { label: '1D', timeframe: '5Min', limit: 100 },
  { label: '1W', timeframe: '30Min', limit: 150 },
  { label: '1M', timeframe: '1Day', limit: 30 },
  { label: '3M', timeframe: '1Day', limit: 90 },
  { label: '1Y', timeframe: '1Day', limit: 260 },
]

export function StockPage() {
  const { symbol: rawSymbol } = useParams()
  const symbol = (rawSymbol ?? '').toUpperCase()
  const [selectedFrame, setSelectedFrame] = useState(timeframes[2])

  const quote = useQuote(symbol)
  const candles = useCandles(symbol, selectedFrame.timeframe, selectedFrame.limit)
  const dailyCandles = useCandles(symbol, '1Day', 260)
  const decisions = useDecisionsForSymbol(symbol)
  const positions = usePositions()
  const position = positions.data?.positions.find((item) => item.symbol === symbol) ?? null

  const title = position?.company_name ?? `${symbol} · US equity`
  const positive = (quote.data?.change_percentage ?? 0) >= 0

  const decisionActions = useMemo(() => {
    const items = decisions.data?.decisions ?? []
    const approved = items.filter((item) => item.risk_status === 'approved').length
    const rejected = items.filter((item) => item.risk_status === 'rejected').length
    const confidence = items.reduce((total, item) => total + item.confidence, 0)
    return {
      buys: items.filter((item) => item.action === 'BUY').length,
      sells: items.filter((item) => item.action === 'SELL').length,
      holds: items.filter((item) => item.action === 'HOLD').length,
      approved,
      rejected,
      averageConfidence: items.length ? (confidence / items.length) * 100 : null,
      latest: items[0]?.created_at ?? null,
    }
  }, [decisions.data])

  const technicals = useMemo(
    () => computeTechnicals(dailyCandles.data?.bars ?? []),
    [dailyCandles.data],
  )

  return (
    <div className="page-stack">
      <Link to="/markets" className="back-link">
        <ArrowLeft size={14} /> Back to markets
      </Link>
      <PageHeader
        eyebrow="Instrument detail"
        title={symbol || 'Unknown symbol'}
        description={title}
        actions={
          quote.data && (
            <div className="instrument-price">
              <strong>{formatMoney(quote.data.price)}</strong>
              <StatusPill tone={positive ? 'positive' : 'negative'}>
                {positive ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                {formatPercent(quote.data.change_percentage)}
              </StatusPill>
            </div>
          )
        }
      />

      <div className="stock-layout">
        <Panel
          className="stock-chart-panel"
          title="Price & volume"
          subtitle="Candles from Alpaca IEX. AI action markers and average entry are overlaid."
          action={
            <div className="segmented segmented--small">
              {timeframes.map((frame) => (
                <button
                  key={frame.label}
                  type="button"
                  className={frame.label === selectedFrame.label ? 'is-active' : ''}
                  onClick={() => setSelectedFrame(frame)}
                >
                  {frame.label}
                </button>
              ))}
            </div>
          }
        >
          {quote.isError || candles.isError ? (
            <ErrorState
              title="Market data unavailable"
              message={quote.error?.message ?? candles.error?.message}
              onRetry={() => {
                void quote.refetch()
                void candles.refetch()
              }}
            />
          ) : candles.isLoading ? (
            <LoadingPanel rows={8} label="Loading price chart" />
          ) : (
            <PriceChart
              bars={candles.data?.bars ?? []}
              decisions={decisions.data?.decisions ?? []}
              position={position}
            />
          )}
          <div className="chart-legend chart-legend--stock">
            <span className="chart-legend__item chart-legend__item--portfolio">
              Candles
            </span>
            <span className="chart-legend__item chart-legend__item--volume">Volume</span>
            <span className="chart-legend__item chart-legend__item--benchmark">
              AI BUY / SELL markers
            </span>
            {position && (
              <span className="chart-legend__item chart-legend__item--entry">
                Average entry
              </span>
            )}
            <span className="chart-legend__meta">
              <Clock3 size={13} /> {selectedFrame.timeframe} bars
            </span>
          </div>
        </Panel>

        <aside className="stock-side">
          <Panel title="Quote" subtitle="Latest IEX snapshot. Times in Tashkent (UZT).">
            {quote.isLoading ? (
              <LoadingPanel rows={4} />
            ) : quote.data ? (
              <div className="quote-detail">
                <div className="quote-detail__row quote-detail__row--large">
                  <span>Last price</span>
                  <strong>{formatMoney(quote.data.price)}</strong>
                </div>
                <div className="quote-detail__row">
                  <span>Bid / Ask</span>
                  <strong className="mono">
                    {formatMoney(quote.data.bid)} / {formatMoney(quote.data.ask)}
                  </strong>
                </div>
                <div className="quote-detail__row">
                  <span>Open</span>
                  <strong className="mono">{formatMoney(quote.data.open)}</strong>
                </div>
                <div className="quote-detail__row">
                  <span>Previous close</span>
                  <strong className="mono">{formatMoney(quote.data.previous_close)}</strong>
                </div>
                <div className="quote-detail__row">
                  <span>Change today</span>
                  <strong
                    className={`mono ${quote.data.change >= 0 ? 'positive' : 'negative'}`}
                  >
                    {quote.data.change >= 0 ? '+' : '−'}
                    {formatMoney(Math.abs(quote.data.change))} (
                    {formatPercent(quote.data.change_percentage)})
                  </strong>
                </div>
                <div className="quote-detail__row">
                  <span>Day range</span>
                  <strong className="mono">
                    {formatMoney(quote.data.low)} – {formatMoney(quote.data.high)}
                  </strong>
                </div>
                <div className="quote-detail__row">
                  <span>Volume</span>
                  <strong className="mono">
                    {formatNumber(quote.data.volume, { compact: true })}
                  </strong>
                </div>
                <div className="quote-detail__row">
                  <span>Snapshot</span>
                  <strong>{formatShortDateTime(quote.data.timestamp)}</strong>
                </div>
              </div>
            ) : (
              <p className="muted">No quote available.</p>
            )}
          </Panel>

          <Panel title="Technical snapshot" subtitle="Daily candles from the last market year.">
            {dailyCandles.isLoading ? (
              <LoadingPanel rows={5} label="Loading technicals" />
            ) : dailyCandles.isError ? (
              <ErrorState
                message={dailyCandles.error?.message}
                onRetry={() => dailyCandles.refetch()}
              />
            ) : technicals ? (
              <div className="technical-list">
                <div>
                  <span title="Relative Strength Index over 14 periods. Above 70 is often read as overbought; below 30 as oversold.">RSI 14</span>
                  <strong
                    className={
                      technicals.rsi14 === null
                        ? ''
                        : technicals.rsi14 >= 70
                          ? 'negative'
                          : technicals.rsi14 <= 30
                            ? 'positive'
                            : ''
                    }
                  >
                    {formatNumber(technicals.rsi14)}
                  </strong>
                </div>
                <div>
                  <span title="Simple moving averages over 20 and 50 daily closes.">SMA 20 / 50</span>
                  <strong className="mono">
                    {formatMoney(technicals.sma20)} / {formatMoney(technicals.sma50)}
                  </strong>
                </div>
                <div>
                  <span title="Price change over the last 5 daily closes.">5d return</span>
                  <strong>{formatPercent(technicals.return5d)}</strong>
                </div>
                <div>
                  <span title="Price change over the last 20 daily closes.">20d return</span>
                  <strong>{formatPercent(technicals.return20d)}</strong>
                </div>
                <div>
                  <span title="Average daily volume over the last 20 sessions.">Avg volume (20d)</span>
                  <strong>{formatNumber(technicals.averageVolume20d, { compact: true })}</strong>
                </div>
                <div>
                  <span title="Latest volume divided by the 20-day average volume.">Relative volume</span>
                  <strong>{formatNumber(technicals.relativeVolume)}</strong>
                </div>
                <div>
                  <span title="Lowest and highest traded price over the last 252 daily candles.">52w range</span>
                  <strong className="mono">
                    {formatMoney(technicals.week52Low)} – {formatMoney(technicals.week52High)}
                  </strong>
                </div>
              </div>
            ) : (
              <p className="muted-block">No daily candles available for technical analysis.</p>
            )}
            <div className="panel-note">
              <CandlestickChart size={14} /> Indicators are calculated from stored market candles,
              not from AI output.
            </div>
          </Panel>

          <Panel title="Your position" subtitle="Source: Alpaca paper account">
            {positions.isLoading ? (
              <LoadingPanel rows={4} />
            ) : position ? (
              <div className="position-detail">
                <div className="position-detail__top">
                  <span className="symbol-tile symbol-tile--large">
                    {position.symbol.slice(0, 2)}
                  </span>
                  <div>
                    <strong>{position.symbol}</strong>
                    <span>{position.company_name}</span>
                  </div>
                  <StatusPill tone={position.unrealized_pl >= 0 ? 'positive' : 'negative'}>
                    {formatPercent(position.unrealized_pl_percentage)}
                  </StatusPill>
                </div>
                <div className="mini-stat-grid">
                  <div>
                    <span>Shares</span>
                    <strong>{formatQuantity(position.quantity)}</strong>
                  </div>
                  <div>
                    <span>Avg entry</span>
                    <strong>{formatMoney(position.average_entry_price)}</strong>
                  </div>
                  <div>
                    <span>Market value</span>
                    <strong>{formatMoney(position.market_value)}</strong>
                  </div>
                  <div>
                    <span>Cost basis</span>
                    <strong>{formatMoney(position.cost_basis)}</strong>
                  </div>
                  <div>
                    <span>Change today</span>
                    <strong
                      className={position.change_today_percentage >= 0 ? 'positive' : 'negative'}
                    >
                      {formatPercent(position.change_today_percentage)}
                    </strong>
                  </div>
                  <div>
                    <span>Unrealized P/L</span>
                    <strong
                      className={
                        position.unrealized_pl >= 0 ? 'positive' : 'negative'
                      }
                    >
                      {formatMoney(position.unrealized_pl, { signed: true })}
                    </strong>
                  </div>
                </div>
                <div className="allocation-row">
                  <span>Portfolio weight</span>
                  <strong>
                    {formatPercent(position.allocation_percentage, {
                      signed: false,
                    })}
                  </strong>
                </div>
              </div>
            ) : (
              <div className="no-position">
                <Layers size={22} />
                <div>
                  <strong>No position</strong>
                  <span>
                    This symbol is on the watchlist, but the portfolio currently holds no
                    shares.
                  </span>
                </div>
              </div>
            )}
          </Panel>

          <Panel title="AI decision stats" subtitle="Stored D1 decision history">
            <div className="decision-stats decision-stats--grid">
              <div>
                <span>Buy</span>
                <strong className="positive">{decisionActions.buys}</strong>
              </div>
              <div>
                <span>Sell</span>
                <strong className="negative">{decisionActions.sells}</strong>
              </div>
              <div>
                <span>Hold</span>
                <strong>{decisionActions.holds}</strong>
              </div>
              <div>
                <span>Risk approved</span>
                <strong className="positive">{decisionActions.approved}</strong>
              </div>
              <div>
                <span>Risk rejected</span>
                <strong className="negative">{decisionActions.rejected}</strong>
              </div>
              <div>
                <span>Avg confidence</span>
                <strong>
                  {decisionActions.averageConfidence === null
                    ? '—'
                    : formatPercent(decisionActions.averageConfidence, {
                        signed: false,
                        digits: 0,
                      })}
                </strong>
              </div>
            </div>
            <div className="decision-stats__latest">
              <span>Latest recorded decision</span>
              <strong>{formatShortDateTime(decisionActions.latest)}</strong>
            </div>
            <div className="panel-note">
              <CandlestickChart size={14} />
              Markers only appear when the decision timestamp falls within the visible candle
              range.
            </div>
          </Panel>
        </aside>
      </div>

      <Panel
        title={`AI decisions for ${symbol}`}
        subtitle="Summaries and evidence returned by the model, plus independent risk results."
      >
        {decisions.isLoading ? (
          <LoadingPanel rows={6} label="Loading AI decisions" />
        ) : decisions.isError ? (
          <ErrorState
            message={decisions.error?.message}
            onRetry={() => decisions.refetch()}
          />
        ) : !decisions.data?.decisions.length ? (
          <EmptyState
            title="No AI decisions for this symbol"
            message="Decisions appear after the AI analyzes this symbol in a completed trading cycle."
            action={
              <Link to="/ai-activity" className="button button--small button--ghost">
                Open the activity log <ArrowUpRight size={14} />
              </Link>
            }
          />
        ) : (
          <div className="decision-list">
            {decisions.data.decisions.map((decision) => (
              <DecisionCard key={decision.id} decision={decision} />
            ))}
          </div>
        )}
      </Panel>

      <div className="stock-footer-note">
        <CircleDollarSign size={15} />
        <span>
          All pricing and positions are paper-trading data. AI-generated evidence is shown
          verbatim as text and is never executed by the dashboard.
        </span>
      </div>
    </div>
  )
}
