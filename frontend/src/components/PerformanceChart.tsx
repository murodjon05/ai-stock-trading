import { useMemo, useState } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { BarChart3, Loader2, TrendingUp } from 'lucide-react'
import { useHistory } from '../api/queries'
import { computeHistoryStats } from '../lib/analytics'
import { formatChartTime, formatDateTime, formatMoney, formatPercent } from '../lib/format'
import { useThemeColors } from '../lib/theme'
import { EmptyState, ErrorState, Skeleton } from './ui'

const periods = [
  { value: '1D', label: '1D' },
  { value: '1W', label: '1W' },
  { value: '1M', label: '1M' },
  { value: 'ALL', label: 'All' },
]

interface ChartPoint {
  timestamp: number
  equity: number
  spyBenchmark: number | null
  capturedAt: string
  dailyReturn: number
}

export function PerformanceChart() {
  const [period, setPeriod] = useState('1M')
  const [compareSpy, setCompareSpy] = useState(true)
  const history = useHistory(period)
  const colors = useThemeColors()

  const data = useMemo<ChartPoint[]>(() => {
    const points = history.data?.points ?? []
    if (!points.length) return []
    const firstWithSpy = points.find((point) => point.spy_price)
    const anchorEquity = points[0].equity
    return points.map((point) => ({
      timestamp: new Date(point.captured_at).getTime(),
      equity: point.equity,
      spyBenchmark:
        compareSpy && firstWithSpy?.spy_price && point.spy_price
          ? Math.round(
              anchorEquity * (point.spy_price / firstWithSpy.spy_price) * 100,
            ) / 100
          : null,
      capturedAt: point.captured_at,
      dailyReturn: point.daily_return_percentage,
    }))
  }, [history.data, compareSpy])

  const benchmarkAvailable = useMemo(
    () => (history.data?.points ?? []).some((point) => point.spy_price !== null),
    [history.data],
  )

  const stats = useMemo(
    () => computeHistoryStats(history.data?.points ?? []),
    [history.data],
  )

  const domain = useMemo<[number, number]>(() => {
    const initial = history.data?.initial_equity ?? 0
    const target = history.data?.target_equity ?? 0
    const values = data.flatMap((point) =>
      point.spyBenchmark === null
        ? [point.equity]
        : [point.equity, point.spyBenchmark],
    )
    if (!values.length) {
      return [Math.min(initial, target) * 0.98, Math.max(initial, target) * 1.02]
    }
    const min = Math.min(...values, initial || values[0])
    const max = Math.max(...values, target || values[0])
    const padding = Math.max((max - min) * 0.06, 20)
    return [Math.floor(min - padding), Math.ceil(max + padding)]
  }, [data, history.data])

  return (
    <section className="panel performance-panel">
      <header className="panel__header performance-panel__header">
        <div>
          <div className="panel-title-row">
            <h2>Portfolio performance</h2>
            <span className="data-badge">D1 SNAPSHOTS</span>
          </div>
          <p>Equity recorded after every AI trading cycle.</p>
        </div>
        <div className="chart-controls">
          <div className="segmented" role="group" aria-label="Portfolio chart period">
            {periods.map((item) => (
              <button
                key={item.value}
                type="button"
                className={item.value === period ? 'is-active' : ''}
                onClick={() => setPeriod(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`compare-toggle ${compareSpy ? 'is-active' : ''}`}
            onClick={() => setCompareSpy((current) => !current)}
            disabled={!benchmarkAvailable}
            title={benchmarkAvailable ? 'Compare with the SPY benchmark' : 'SPY data is not available yet'}
          >
            <TrendingUp size={14} /> SPY
          </button>
        </div>
      </header>

      {history.isLoading ? (
        <div className="chart-skeleton">
          <Loader2 size={22} className="spin" />
          <Skeleton className="skeleton--line" />
        </div>
      ) : history.isError ? (
        <ErrorState
          title="Performance data unavailable"
          message="The portfolio snapshot history could not be loaded."
          onRetry={() => history.refetch()}
        />
      ) : !data.length ? (
        <EmptyState
          title="No portfolio snapshots yet"
          message="The chart will populate with real D1 snapshots after the first AI trading cycle."
        />
      ) : (
        <div className="chart-wrap">
          <div className="chart-legend">
            <span className="chart-legend__item chart-legend__item--portfolio">
              Portfolio
            </span>
            {compareSpy && benchmarkAvailable && (
              <span className="chart-legend__item chart-legend__item--benchmark">
                SPY benchmark
              </span>
            )}
            <span className="chart-legend__meta">
              <BarChart3 size={13} /> {data.length} snapshots
            </span>
          </div>
          <ResponsiveContainer width="100%" height={350}>
            <AreaChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="portfolioArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={colors.positive} stopOpacity={0.28} />
                  <stop offset="72%" stopColor={colors.positive} stopOpacity={0.04} />
                  <stop offset="100%" stopColor={colors.positive} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={colors.border} strokeDasharray="3 5" vertical={false} />
              <XAxis
                dataKey="timestamp"
                type="number"
                domain={['dataMin', 'dataMax']}
                tickFormatter={(value) =>
                  formatChartTime(Number(value) / 1000, period)
                }
                axisLine={false}
                tickLine={false}
                tick={{ fill: colors.muted, fontSize: 11 }}
                minTickGap={42}
              />
              <YAxis
                domain={domain}
                tickFormatter={(value) => formatMoney(Number(value), { compact: true })}
                axisLine={false}
                tickLine={false}
                tick={{ fill: colors.muted, fontSize: 11 }}
                width={70}
              />
              <Tooltip
                contentStyle={{
                  background: colors.panel,
                  border: `1px solid ${colors.borderStrong}`,
                  borderRadius: 10,
                  boxShadow: '0 18px 40px rgba(0, 0, 0, 0.35)',
                  fontSize: 12,
                }}
                labelStyle={{ color: colors.muted, marginBottom: 6 }}
                labelFormatter={(_value, payload) => {
                  const item = payload?.[0]?.payload as ChartPoint | undefined
                  return item ? formatDateTime(item.capturedAt) : ''
                }}
                formatter={(value, name) => [
                  formatMoney(Number(value)),
                  name === 'equity' ? 'Portfolio' : 'SPY benchmark',
                ]}
              />
              {history.data?.initial_equity && (
                <ReferenceLine
                  y={history.data.initial_equity}
                  stroke={colors.mutedSoft}
                  strokeDasharray="5 5"
                  label={{
                    value: `Start ${formatMoney(history.data.initial_equity, { compact: true })}`,
                    fill: colors.muted,
                    fontSize: 10,
                    position: 'insideTopLeft',
                  }}
                />
              )}
              {history.data?.target_equity && (
                <ReferenceLine
                  y={history.data.target_equity}
                  stroke={colors.warning}
                  strokeDasharray="5 5"
                  label={{
                    value: `Target ${formatMoney(history.data.target_equity, { compact: true })}`,
                    fill: colors.warning,
                    fontSize: 10,
                    position: 'insideBottomLeft',
                  }}
                />
              )}
              <Area
                type="monotone"
                dataKey="equity"
                stroke={colors.positive}
                strokeWidth={2.2}
                fill="url(#portfolioArea)"
                dot={
                  data.length < 3
                    ? { r: 2.5, fill: colors.positive, strokeWidth: 0 }
                    : false
                }
                activeDot={{
                  r: 4,
                  fill: colors.positive,
                  stroke: colors.bg,
                  strokeWidth: 2,
                }}
              />
              {compareSpy && benchmarkAvailable && (
                <Line
                  type="monotone"
                  dataKey="spyBenchmark"
                  stroke={colors.info}
                  strokeWidth={1.4}
                  strokeDasharray="4 4"
                  dot={false}
                  connectNulls
                />
              )}
            </AreaChart>
          </ResponsiveContainer>
          {stats && (
            <div className="chart-stats">
              <div>
                <span>Period return</span>
                <strong className={stats.returnPercentage >= 0 ? 'positive' : 'negative'}>
                  {formatPercent(stats.returnPercentage)}
                </strong>
              </div>
              <div>
                <span>Max drawdown</span>
                <strong className={stats.maxDrawdownPercentage > 0 ? 'negative' : ''}>
                  {formatPercent(stats.maxDrawdownPercentage, {
                    signed: false,
                    digits: 2,
                  })}
                </strong>
              </div>
              <div>
                <span>Best day</span>
                <strong className="positive">
                  {formatPercent(stats.bestDayPercentage)}
                </strong>
              </div>
              <div>
                <span>Worst day</span>
                <strong className="negative">
                  {formatPercent(stats.worstDayPercentage)}
                </strong>
              </div>
              <div>
                <span>Positive sessions</span>
                <strong>
                  {stats.positiveDays}
                  <small> / {stats.positiveDays + stats.negativeDays}</small>
                </strong>
              </div>
              <div>
                <span>Snapshots</span>
                <strong>{stats.snapshots}</strong>
              </div>
            </div>
          )}
          <div className="chart-footer">
            <span>
              Latest daily return{' '}
              <strong
                className={
                  (data[data.length - 1]?.dailyReturn ?? 0) >= 0 ? 'positive' : 'negative'
                }
              >
                {formatPercent(data[data.length - 1]?.dailyReturn ?? 0)}
              </strong>
            </span>
            <span>Benchmark shown in portfolio-equivalent dollars</span>
          </div>
        </div>
      )}
    </section>
  )
}
