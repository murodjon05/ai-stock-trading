import { Clock3, Database, Newspaper, TrendingUp } from 'lucide-react'
import { useRun } from '../api/queries'
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPercent,
} from '../lib/format'
import { ErrorState, LoadingPanel } from './ui'

export function RunContextPanel({ runId }: { runId: string }) {
  const run = useRun(runId)

  if (run.isLoading) {
    return <LoadingPanel rows={4} label="Loading market context" />
  }

  if (run.isError) {
    return (
      <ErrorState
        title="Run context unavailable"
        message={run.error?.message}
        onRetry={() => run.refetch()}
      />
    )
  }

  const context = run.data?.context_snapshot
  const symbols = Object.entries(context?.symbols ?? {})
  if (!context || !symbols.length) {
    return (
      <p className="muted-block">
        No market context snapshot was stored for this run.
      </p>
    )
  }

  const failures = context.data_failures ?? []

  return (
    <div className="run-context">
      <div className="run-context__meta">
        <div>
          <span>
            <Clock3 size={13} /> Context captured
          </span>
          <strong>{formatDateTime(context.as_of)}</strong>
        </div>
        <div>
          <span>
            <TrendingUp size={13} /> {context.benchmark?.symbol ?? 'SPY'} benchmark
          </span>
          <strong>
            {formatMoney(context.benchmark?.price)}{' '}
            <em
              className={
                (context.benchmark?.change_percentage ?? 0) >= 0 ? 'positive' : 'negative'
              }
            >
              {formatPercent(context.benchmark?.change_percentage)}
            </em>
          </strong>
        </div>
        <div>
          <span>
            <Clock3 size={13} /> Market clock
          </span>
          <strong>
            {context.market_clock?.is_open ? 'Open' : 'Closed'}
            {context.market_clock?.next_close
              ? ` · closes ${formatDateTime(context.market_clock.next_close)}`
              : ''}
          </strong>
        </div>
      </div>

      <div className="table-wrap run-context__table">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Symbol</th>
              <th scope="col" className="numeric">Price</th>
              <th scope="col" className="numeric">Change</th>
              <th scope="col" className="numeric" title="Relative Strength Index over 14 periods.">RSI 14</th>
              <th scope="col" className="numeric" title="20-day simple moving average.">SMA 20</th>
              <th scope="col" className="numeric" title="50-day simple moving average.">SMA 50</th>
              <th scope="col" className="numeric" title="5-day price return.">5d</th>
              <th scope="col" className="numeric" title="20-day price return.">20d</th>
              <th scope="col" className="numeric" title="Latest volume divided by 20-day average volume.">Rel. vol</th>
              <th scope="col" className="numeric">News</th>
            </tr>
          </thead>
          <tbody>
            {symbols.map(([symbol, data]) => (
              <tr key={symbol}>
                <td>
                  <strong className="mono">{symbol}</strong>
                </td>
                <td className="numeric mono">{formatMoney(data.price)}</td>
                <td
                  className={`numeric mono ${
                    (data.change_percentage ?? 0) >= 0 ? 'positive' : 'negative'
                  }`}
                >
                  {formatPercent(data.change_percentage)}
                </td>
                <td className="numeric mono">{formatNumber(data.rsi_14)}</td>
                <td className="numeric mono">{formatMoney(data.sma_20)}</td>
                <td className="numeric mono">{formatMoney(data.sma_50)}</td>
                <td className="numeric mono">{formatPercent(data.return_5d_percentage)}</td>
                <td className="numeric mono">{formatPercent(data.return_20d_percentage)}</td>
                <td className="numeric mono">{formatNumber(data.relative_volume)}</td>
                <td className="numeric mono">{data.recent_news?.length ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {failures.length > 0 && (
        <div className="run-context__warning">
          <Database size={14} />
          <span>{failures.join(' · ')}</span>
        </div>
      )}

      <div className="run-context__note">
        <Newspaper size={13} /> Headlines and market text are treated as untrusted data by the
        model.
      </div>
    </div>
  )
}
