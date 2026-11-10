import { Link } from 'react-router-dom'
import {
  Activity,
  ArrowUpRight,
  BrainCircuit,
  CalendarClock,
  CircleDollarSign,
  Clock3,
  Cpu,
  Landmark,
  RefreshCw,
  ShieldCheck,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { usePositions, useRuns, useSummary, useTradingConfig } from '../api/queries'
import { AllocationPanel } from '../components/AllocationPanel'
import { PerformanceChart } from '../components/PerformanceChart'
import { PositionsTable } from '../components/PositionsTable'
import { RiskGuardrails } from '../components/RiskGuardrails'
import { RunCard } from '../components/RunCard'
import {
  EmptyState,
  ErrorState,
  LoadingPanel,
  MetricCard,
  PageHeader,
  Panel,
  ProgressBar,
  StatTile,
  StatusPill,
} from '../components/ui'
import {
  clamp,
  formatDate,
  formatDateTime,
  formatMoney,
  formatPercent,
  formatRelative,
} from '../lib/format'

export function OverviewPage() {
  const queryClient = useQueryClient()
  const summary = useSummary()
  const positions = usePositions()
  const runs = useRuns(4)
  const config = useTradingConfig()

  const refresh = () => {
    void queryClient.invalidateQueries()
  }

  if (summary.isLoading) {
    return (
      <div className="page-stack">
        <PageHeader
          eyebrow="Autonomous portfolio"
          title="Portfolio overview"
          description="Live paper account, AI decisions and portfolio progress."
        />
        <div className="metric-grid">
          {Array.from({ length: 4 }).map((_, index) => (
            <LoadingPanel key={index} rows={2} label="Loading account metrics" />
          ))}
        </div>
        <LoadingPanel rows={6} label="Loading portfolio chart" />
      </div>
    )
  }

  if (summary.isError || !summary.data) {
    return (
      <div className="page-stack">
        <PageHeader
          eyebrow="Autonomous portfolio"
          title="Portfolio overview"
          description="Live paper account, AI decisions and portfolio progress."
        />
        <ErrorState
          title="Dashboard unavailable"
          message={summary.error?.message ?? 'The dashboard summary could not be loaded.'}
          onRetry={() => summary.refetch()}
        />
      </div>
    )
  }

  const data = summary.data
  const account = data.account
  const objective = data.objective
  const trading = data.trading
  const positionsData = positions.data?.positions ?? []
  const progress = objective.progress_percentage
  const positiveTotal = (account?.total_pl ?? 0) >= 0
  const positiveDay = (account?.daily_pl ?? 0) >= 0
  const timeProgress =
    objective.days_remaining !== null && objective.target_period_days > 0
      ? clamp(
          ((objective.target_period_days - objective.days_remaining) /
            objective.target_period_days) *
            100,
        )
      : null

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Autonomous portfolio"
        title="Portfolio overview"
        description="Live paper account, AI decisions and progress toward the experiment target."
        actions={
          <>
            <StatusPill tone={trading.enabled ? 'positive' : 'warning'}>
              {trading.enabled ? 'Automation active' : 'Automation paused'}
            </StatusPill>
            <button type="button" className="button button--ghost" onClick={refresh}>
              <RefreshCw size={15} /> Refresh
            </button>
          </>
        }
      />

      {!account && (
        <div className="inline-alert inline-alert--warning">
          <Landmark size={18} />
          <div>
            <strong>Live Alpaca account unavailable</strong>
            <span>
              {trading.alpaca_error ??
                'Configure Alpaca credentials to retrieve live paper-account data.'}
            </span>
          </div>
        </div>
      )}

      {account?.source === 'snapshot' && (
        <div className="inline-alert inline-alert--warning">
          <Clock3 size={18} />
          <div>
            <strong>Showing the latest verified snapshot</strong>
            <span>
              The live account could not be reached. Values are from the last portfolio
              snapshot captured at {formatDateTime(account.captured_at)}.
            </span>
          </div>
        </div>
      )}

      {!trading.llm_configured && (
        <div className="inline-alert inline-alert--warning">
          <Cpu size={18} />
          <div>
            <strong>LLM credential is not configured</strong>
            <span>{trading.llm_error ?? 'Add the required Worker Secret before enabling trading.'}</span>
          </div>
        </div>
      )}

      <section className="objective-card">
        <div className="objective-card__glow" aria-hidden="true" />
        <div className="objective-card__main">
          <span className="eyebrow">
            <Target size={13} /> {objective.target_period_days}-day experiment
          </span>
          <div className="objective-card__numbers">
            <div>
              <span>Starting capital</span>
              <strong>{formatMoney(objective.initial_equity_usd)}</strong>
            </div>
            <span className="objective-card__arrow">→</span>
            <div>
              <span>Current equity</span>
              <strong>{formatMoney(account?.equity)}</strong>
            </div>
            <span className="objective-card__arrow">→</span>
            <div>
              <span>Experiment target</span>
              <strong>{formatMoney(objective.target_equity_usd)}</strong>
            </div>
          </div>
          <div className="objective-card__progress">
            <div className="objective-card__progress-labels">
              <span>Progress to target</span>
              <strong>{progress === null ? '—' : formatPercent(progress, { signed: false, digits: 1 })}</strong>
            </div>
            <ProgressBar value={clamp(progress ?? 0)} label="Progress to portfolio target" />
            <div className="objective-card__progress-meta">
              <span>
                {objective.remaining_to_target !== null
                  ? `${formatMoney(objective.remaining_to_target)} remaining`
                  : 'Awaiting live account data'}
              </span>
              <span>
                {objective.days_remaining !== null
                  ? `${objective.days_remaining} days left in experiment`
                  : 'Target window pending'}
              </span>
            </div>
            {timeProgress !== null && (
              <div className="objective-card__timeline">
                <div className="objective-card__progress-labels">
                  <span>Experiment timeline</span>
                  <strong>{formatPercent(timeProgress, { signed: false, digits: 0 })} elapsed</strong>
                </div>
                <ProgressBar
                  value={timeProgress}
                  tone="info"
                  label="Experiment timeline elapsed"
                />
              </div>
            )}
          </div>
        </div>
        <aside className="objective-card__aside">
          <span className="objective-card__aside-label">Current mandate</span>
          <p>
            Grow the paper portfolio without taking excessive risk. The{' '}
            {formatMoney(objective.target_equity_usd)} milestone is a checkpoint, not an
            instruction to override the risk engine. Trading continues afterward.
          </p>
          <div className="objective-card__model">
            <Cpu size={16} />
            <div>
              <span>Active model</span>
              <strong>{data.ai_model?.display_name ?? 'Not configured'}</strong>
            </div>
          </div>
          <div className="objective-card__model">
            <CalendarClock size={16} />
            <div>
              <span>Target checkpoint</span>
              <strong>
                {objective.target_date ? formatDate(objective.target_date) : 'Window pending'}
              </strong>
            </div>
          </div>
          <div className="objective-card__model">
            <Clock3 size={16} />
            <div>
              <span>Next scheduled cycle</span>
              <strong>
                {trading.next_run_at ? formatDateTime(trading.next_run_at) : 'Paused'}
              </strong>
            </div>
          </div>
        </aside>
      </section>

      <div className="metric-grid">
        <MetricCard
          label="Portfolio value"
          value={formatMoney(account?.equity)}
          hint={`Started at ${formatMoney(objective.initial_equity_usd)}`}
          icon={<CircleDollarSign size={17} />}
          tone="positive"
        />
        <MetricCard
          label="Total profit / loss"
          value={
            <span className={positiveTotal ? 'positive' : 'negative'}>
              {formatMoney(account?.total_pl, { signed: true })}
            </span>
          }
          delta={formatPercent(account?.total_return_percentage)}
          hint="Since experiment start"
          icon={positiveTotal ? <TrendingUp size={17} /> : <TrendingDown size={17} />}
          tone={positiveTotal ? 'positive' : 'negative'}
        />
        <MetricCard
          label="Today's P/L"
          value={
            <span className={positiveDay ? 'positive' : 'negative'}>
              {formatMoney(account?.daily_pl, { signed: true })}
            </span>
          }
          delta={formatPercent(account?.daily_return_percentage)}
          hint={
            trading.market_status === 'open'
              ? 'Market in session'
              : trading.market_status === 'closed'
                ? 'Market closed'
                : 'Market status unavailable'
          }
          icon={<Activity size={17} />}
          tone={positiveDay ? 'positive' : 'negative'}
        />
        <MetricCard
          label="Cash available"
          value={formatMoney(account?.cash)}
          hint={`${formatMoney(account?.long_market_value)} invested`}
          icon={<Wallet size={17} />}
        />
      </div>

      <div className="quick-stats">
        <StatTile
          label="Buying power"
          value={formatMoney(account?.buying_power)}
          hint="Available through the broker"
          icon={<Landmark size={15} />}
        />
        <StatTile
          label="Last equity"
          value={formatMoney(account?.last_equity)}
          hint="Previous session close"
          icon={<Clock3 size={15} />}
        />
        <StatTile
          label="Invested capital"
          value={formatMoney(account?.long_market_value)}
          hint={`${formatPercent(
            account && account.equity > 0
              ? (account.long_market_value / account.equity) * 100
              : 0,
            { signed: false, digits: 1 },
          )} of equity deployed`}
          icon={<CircleDollarSign size={15} />}
        />
        <StatTile
          label="Account source"
          value={account?.source === 'snapshot' ? 'Snapshot' : account ? 'Live' : 'Unavailable'}
          hint={
            account?.source === 'snapshot'
              ? `Captured ${formatDateTime(account.captured_at)}`
              : account
                ? `${account.currency} · ${account.status}`
                : 'No account payload'
          }
          icon={<Activity size={15} />}
          tone={account?.source === 'snapshot' ? 'warning' : account ? 'positive' : 'negative'}
        />
      </div>

      <div className="overview-grid">
        <PerformanceChart />
        <Panel className="pulse-panel" title="System pulse" subtitle="Execution environment">
          <div className="pulse-list">
            <div className="pulse-item">
              <span className="pulse-item__icon">
                <BrainCircuit size={16} />
              </span>
              <div>
                <span>AI model</span>
                <strong>{data.ai_model?.display_name ?? 'Not configured'}</strong>
                <small>
                  {data.ai_model
                    ? `${data.ai_model.provider_id} / ${data.ai_model.model_id}`
                    : 'Configure llm_config in D1'}
                </small>
              </div>
              <StatusPill tone={trading.llm_configured ? 'positive' : 'negative'}>
                {trading.llm_configured ? 'Ready' : 'No key'}
              </StatusPill>
            </div>

            <div className="pulse-item">
              <span className="pulse-item__icon">
                <Landmark size={16} />
              </span>
              <div>
                <span>Alpaca paper account</span>
                <strong>{trading.alpaca_connected ? 'Connected' : 'Unavailable'}</strong>
                <small>Endpoint fixed to paper-api.alpaca.markets</small>
              </div>
              <StatusPill tone={trading.alpaca_connected ? 'positive' : 'negative'}>
                {trading.alpaca_connected ? 'Live' : 'Offline'}
              </StatusPill>
            </div>

            <div className="pulse-item">
              <span className="pulse-item__icon">
                <ShieldCheck size={16} />
              </span>
              <div>
                <span>Automation</span>
                <strong>{trading.enabled ? 'Autonomous trading enabled' : 'Paused by safety switch'}</strong>
                <small>{trading.decision_interval_hours}h decision interval</small>
              </div>
              <StatusPill tone={trading.enabled ? 'positive' : 'warning'}>
                {trading.enabled ? 'Active' : 'Paused'}
              </StatusPill>
            </div>

            <div className="pulse-item">
              <span className="pulse-item__icon">
                <Clock3 size={16} />
              </span>
              <div>
                <span>Last execution</span>
                <strong>
                  {trading.last_execution_at
                    ? formatRelative(trading.last_execution_at)
                    : 'No cycle yet'}
                </strong>
                <small>
                  {trading.last_execution_at
                    ? formatDateTime(trading.last_execution_at)
                    : 'Waiting for first scheduled run'}
                </small>
              </div>
              <StatusPill
                tone={
                  trading.market_open === true
                    ? 'positive'
                    : trading.market_open === false
                      ? 'neutral'
                      : 'warning'
                }
              >
                {trading.market_open === true
                  ? 'Market open'
                  : trading.market_open === false
                    ? 'Market closed'
                    : 'Unknown'}
              </StatusPill>
            </div>
          </div>

          <Link to="/system" className="text-link pulse-panel__link">
            Open system controls <ArrowUpRight size={14} />
          </Link>
        </Panel>
      </div>

      <div className="insight-grid">
        <AllocationPanel account={account} />
        <RiskGuardrails
          config={config.data}
          account={account}
          positions={positionsData}
        />
        <Panel
          title="Session & execution"
          subtitle="Market access, schedule and last verified activity. Times in Tashkent (UZT)."
        >
          <div className="session-list">
            <div>
              <span>Market status</span>
              <StatusPill
                tone={
                  trading.market_open === true
                    ? 'positive'
                    : trading.market_open === false
                      ? 'neutral'
                      : 'warning'
                }
              >
                {trading.market_status === 'open'
                  ? 'Open'
                  : trading.market_status === 'closed'
                    ? 'Closed'
                    : 'Unknown'}
              </StatusPill>
            </div>
            <div>
              <span>Next open</span>
              <strong>{formatDateTime(trading.next_open)}</strong>
            </div>
            <div>
              <span>Next close</span>
              <strong>{formatDateTime(trading.next_close)}</strong>
            </div>
            <div>
              <span>Decision interval</span>
              <strong>{trading.decision_interval_hours} hour(s)</strong>
            </div>
            <div>
              <span>Last successful run</span>
              <strong>{formatDateTime(trading.last_successful_run_at)}</strong>
            </div>
            <div>
              <span>Latest snapshot</span>
              <strong>{formatDateTime(data.latest_snapshot?.captured_at)}</strong>
            </div>
            <div>
              <span>Server time</span>
              <strong>{formatDateTime(data.server_time)}</strong>
            </div>
          </div>
          <div className="panel-note">
            <Clock3 size={14} /> Orders are only submitted while the US market is open.
          </div>
        </Panel>
      </div>

      <Panel
        title="Open positions"
        subtitle={`${positionsData.length} positions · ${formatPercent(
          account ? (account.long_market_value / Math.max(account.equity, 1)) * 100 : 0,
          { signed: false, digits: 1 },
        )} invested`}
        action={
          <Link to="/markets" className="text-link">
            Explore markets <ArrowUpRight size={14} />
          </Link>
        }
      >
        {positions.isLoading ? (
          <LoadingPanel rows={5} label="Loading positions" />
        ) : positions.isError ? (
          <ErrorState
            message={positions.error?.message}
            onRetry={() => positions.refetch()}
          />
        ) : (
          <PositionsTable positions={positionsData} />
        )}
      </Panel>

      <Panel
        title="Latest AI activity"
        subtitle="Every execution and every HOLD decision is recorded."
        action={
          <Link to="/ai-activity" className="text-link">
            Full activity log <ArrowUpRight size={14} />
          </Link>
        }
      >
        {runs.isLoading ? (
          <LoadingPanel rows={6} label="Loading AI activity" />
        ) : runs.isError ? (
          <ErrorState
            message={runs.error?.message}
            onRetry={() => runs.refetch()}
          />
        ) : !runs.data?.runs.length ? (
          <EmptyState
            title="No AI executions yet"
            message="When autonomous trading is enabled and the market is open, completed cycles will appear here."
          />
        ) : (
          <div className="run-list">
            {runs.data.runs.map((run) => (
              <RunCard key={run.id} run={run} compact />
            ))}
          </div>
        )}
      </Panel>
    </div>
  )
}
