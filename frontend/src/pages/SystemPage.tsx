import { useState } from 'react'
import {
  Activity,
  Ban,
  BrainCircuit,
  CheckCircle2,
  CircleAlert,
  Cpu,
  Database,
  Landmark,
  Loader2,
  PlugZap,
  ShieldAlert,
  ShieldCheck,
  Timer,
  Zap,
} from 'lucide-react'
import {
  useHealth,
  useHistory,
  useLlmConfig,
  usePositions,
  useSummary,
  useTradingActions,
  useTradingConfig,
} from '../api/queries'
import { useToast } from '../components/Toast'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { RiskGuardrails } from '../components/RiskGuardrails'
import {
  ErrorState,
  LoadingPanel,
  PageHeader,
  Panel,
  ProgressBar,
  StatTile,
  StatusPill,
} from '../components/ui'
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatPercent,
  formatRelative,
  unsignedPercentFromFraction,
} from '../lib/format'

type ConfirmAction = 'pause' | 'resume' | 'run' | null

export function SystemPage() {
  const summary = useSummary()
  const llm = useLlmConfig()
  const tradingConfig = useTradingConfig()
  const health = useHealth()
  const history = useHistory('ALL')
  const positions = usePositions()
  const actions = useTradingActions()
  const { pushToast } = useToast()
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null)
  const [runningAction, setRunningAction] = useState<ConfirmAction>(null)
  const [lastModelTest, setLastModelTest] = useState<{
    displayName: string
    latencyMs: number
    at: string
  } | null>(null)

  if (summary.isLoading) {
    return (
      <div className="page-stack">
        <PageHeader compact title="System" />
        <LoadingPanel rows={8} label="Loading system controls" />
      </div>
    )
  }

  if (summary.isError || !summary.data) {
    return (
      <div className="page-stack">
        <PageHeader compact title="System" />
        <ErrorState
          message={summary.error?.message}
          onRetry={() => summary.refetch()}
        />
      </div>
    )
  }

  const data = summary.data
  const account = data.account
  const trading = data.trading
  const pending = actions.pause.isPending || actions.resume.isPending || actions.runOnce.isPending

  const close = () => {
    if (!pending) setConfirmAction(null)
  }

  const onConfirm = async () => {
    if (!confirmAction) return
    setRunningAction(confirmAction)
    try {
      if (confirmAction === 'pause') {
        await actions.pause.mutateAsync()
        pushToast('Automated trading paused. The global kill switch is active.', 'success')
      } else if (confirmAction === 'resume') {
        await actions.resume.mutateAsync()
        pushToast('Automated trading resumed after account and credential checks.', 'success')
      } else {
        const result = await actions.runOnce.mutateAsync()
        pushToast(
          `Cycle completed: ${result.decision_count} decisions and ${result.order_count} orders.`,
          'success',
        )
      }
      setConfirmAction(null)
    } catch (error) {
      pushToast(
        error instanceof Error ? error.message : 'The system action failed.',
        'error',
      )
    } finally {
      setRunningAction(null)
    }
  }

  const testModel = async () => {
    try {
      const result = await actions.testLlm.mutateAsync()
      setLastModelTest({
        displayName: result.display_name,
        latencyMs: result.latency_ms,
        at: new Date().toISOString(),
      })
      pushToast(
        `${result.display_name} responded in ${result.latency_ms}ms.`,
        'success',
      )
    } catch (error) {
      pushToast(
        error instanceof Error ? error.message : 'The LLM connectivity test failed.',
        'error',
      )
    }
  }

  const config = tradingConfig.data

  return (
    <div className="page-stack">
      <PageHeader
        compact
        title="System"
        actions={
          <StatusPill tone={trading.enabled ? 'positive' : 'warning'}>
            {trading.enabled ? 'Trading active' : 'Kill switch engaged'}
          </StatusPill>
        }
      />

      {!trading.alpaca_connected && (
        <div className="inline-alert inline-alert--warning">
          <Landmark size={18} />
          <div>
            <strong>Alpaca paper account is not connected</strong>
            <span>{trading.alpaca_error ?? 'Check the Worker Secrets and paper account status.'}</span>
          </div>
        </div>
      )}

      {!trading.llm_configured && (
        <div className="inline-alert inline-alert--warning">
          <Cpu size={18} />
          <div>
            <strong>LLM credential is missing</strong>
            <span>{trading.llm_error ?? 'Configure the selected provider key in Worker Secrets.'}</span>
          </div>
        </div>
      )}

      <div className="system-grid">
        <Panel
          className="control-panel"
          title="Automation control"
          subtitle="Human-in-the-loop safety layer"
        >
          <div className="control-state">
            <span className={`control-state__icon ${trading.enabled ? 'is-on' : 'is-off'}`}>
              {trading.enabled ? <Activity size={22} /> : <Ban size={22} />}
            </span>
            <div>
              <span>Current state</span>
              <strong>{trading.enabled ? 'Autonomous trading enabled' : 'Trading halted by kill switch'}</strong>
              <p>
                {trading.enabled
                  ? 'The Cron trigger can execute risk-approved paper orders during market hours.'
                  : 'No orders can be submitted. Resume requires explicit confirmation and fresh account verification.'}
              </p>
            </div>
          </div>

          <div className="control-facts">
            <div>
              <span>Decision interval</span>
              <strong>{trading.decision_interval_hours} hour(s)</strong>
            </div>
            <div>
              <span>Market</span>
              <strong>{trading.market_status}</strong>
            </div>
            <div>
              <span>Next scheduled run</span>
              <strong>
                {trading.next_run_at ? formatDateTime(trading.next_run_at) : 'Paused'}
              </strong>
            </div>
            <div>
              <span>Next market open</span>
              <strong>{formatDateTime(trading.next_open)}</strong>
            </div>
            <div>
              <span>Next market close</span>
              <strong>{formatDateTime(trading.next_close)}</strong>
            </div>
            <div>
              <span>Exchange timezone</span>
              <strong>{config?.market_timezone ?? '—'}</strong>
            </div>
          </div>

          <div className="control-actions">
            {trading.enabled ? (
              <button
                type="button"
                className="button button--danger"
                onClick={() => setConfirmAction('pause')}
                disabled={pending}
              >
                <ShieldAlert size={16} /> Pause automation
              </button>
            ) : (
              <button
                type="button"
                className="button button--primary"
                onClick={() => setConfirmAction('resume')}
                disabled={pending}
              >
                <ShieldCheck size={16} /> Resume automation
              </button>
            )}
            <button
              type="button"
              className="button button--ghost"
              onClick={() => setConfirmAction('run')}
              disabled={pending || !trading.enabled || trading.market_open === false}
              title={
                !trading.enabled
                  ? 'Enable trading before running a manual cycle.'
                  : trading.market_open === false
                    ? 'Manual execution is unavailable while the market is closed.'
                    : 'Run one AI trading cycle now'
              }
            >
              <Zap size={16} /> Run a cycle
            </button>
            <button
              type="button"
              className="button button--ghost"
              onClick={testModel}
              disabled={actions.testLlm.isPending || !trading.llm_configured}
            >
              {actions.testLlm.isPending ? (
                <Loader2 size={16} className="spin" />
              ) : (
                <PlugZap size={16} />
              )}
              Test model connection
            </button>
          </div>

          <div className="control-last">
            <div>
              <span>Last successful run</span>
              <strong>{formatDateTime(trading.last_successful_run_at)}</strong>
            </div>
            <div>
              <span>Last failed run</span>
              <strong>{formatDateTime(trading.last_failed_run_at)}</strong>
            </div>
            <div>
              <span>Active execution</span>
              <strong>{trading.active_run_id ? 'In progress' : 'None'}</strong>
            </div>
          </div>
        </Panel>

        <Panel title="Connection health" subtitle="Paper broker and AI provider">
          <div className="connection-list">
            <div className="connection-item">
              <span className={`connection-icon ${trading.alpaca_connected ? 'is-good' : 'is-bad'}`}>
                <Landmark size={18} />
              </span>
              <div>
                <strong>Alpaca Paper Trading</strong>
                <span>paper-api.alpaca.markets · US equities</span>
              </div>
              <StatusPill tone={trading.alpaca_connected ? 'positive' : 'negative'}>
                {trading.alpaca_connected ? 'Connected' : 'Unavailable'}
              </StatusPill>
            </div>
            <div className="connection-item">
              <span className={`connection-icon ${trading.llm_configured ? 'is-good' : 'is-bad'}`}>
                <BrainCircuit size={18} />
              </span>
              <div>
                <strong>{llm.data?.display_name ?? 'LLM provider'}</strong>
                <span>
                  {llm.data?.model_id ?? 'No active model'}
                  {lastModelTest
                    ? ` · ${lastModelTest.latencyMs}ms · tested ${formatRelative(lastModelTest.at)}`
                    : ' · no test this session'}
                </span>
              </div>
              <StatusPill tone={trading.llm_configured ? 'positive' : 'negative'}>
                {trading.llm_configured ? 'Key configured' : 'Missing key'}
              </StatusPill>
            </div>
            <div className="connection-item">
              <span
                className={`connection-icon ${
                  health.isLoading
                    ? 'is-neutral'
                    : health.data?.database === 'ok'
                      ? 'is-good'
                      : 'is-bad'
                }`}
              >
                <Database size={18} />
              </span>
              <div>
                <strong>Backend & D1</strong>
                <span>
                  {health.isLoading
                    ? 'Checking database health…'
                    : health.isError
                      ? 'Health endpoint unavailable'
                      : `Database ${health.data?.database ?? 'unknown'} · checked ${formatDateTime(health.data?.timestamp)}`}
                </span>
              </div>
              <StatusPill
                tone={
                  health.data?.status === 'ok'
                    ? 'positive'
                    : health.isLoading
                      ? 'neutral'
                      : 'negative'
                }
              >
                {health.data?.status ?? (health.isLoading ? 'Checking' : 'Unknown')}
              </StatusPill>
            </div>
            <div className="connection-item">
              <span className="connection-icon is-neutral">
                <Timer size={18} />
              </span>
              <div>
                <strong>Cloudflare Cron</strong>
                <span>*/30 * * * 2-6 · UTC weekdays</span>
              </div>
              <StatusPill tone={trading.enabled ? 'info' : 'neutral'}>Scheduled</StatusPill>
            </div>
          </div>

          <div className="connection-note">
            <CircleAlert size={15} />
            <p>
              Provider failures never fall back to another model. A failed or malformed AI call
              results in no orders.
            </p>
          </div>
        </Panel>
      </div>

      <div className="objective-mini-grid">
        <div className="objective-mini">
          <span>Paper equity</span>
          <strong>{formatMoney(account?.equity)}</strong>
          <small>{account?.source === 'snapshot' ? 'Last verified snapshot' : 'Live Alpaca account'}</small>
        </div>
        <div className="objective-mini">
          <span>Target milestone</span>
          <strong>{formatMoney(data.objective.target_equity_usd)}</strong>
          <small>
            {data.objective.days_remaining !== null
              ? `${data.objective.days_remaining} days remaining`
              : 'Experiment window'} 
          </small>
        </div>
        <div className="objective-mini objective-mini--wide">
          <div className="objective-mini__progress-top">
            <span>Progress to target</span>
            <strong>
              {data.objective.progress_percentage === null
                ? '—'
                : formatPercent(data.objective.progress_percentage, {
                    signed: false,
                    digits: 1,
                  })}
            </strong>
          </div>
          <ProgressBar
            value={Math.max(0, data.objective.progress_percentage ?? 0)}
            label="Target progress"
          />
          <small>Trading continues after the milestone; risk limits always apply.</small>
        </div>
      </div>

      <Panel
        title="Account snapshot"
        subtitle="Additional broker-reported fields from the live paper account."
      >
        <div className="account-detail-grid">
          <StatTile
            label="Buying power"
            value={formatMoney(account?.buying_power)}
            hint="Available to open new positions"
          />
          <StatTile
            label="Portfolio value"
            value={formatMoney(account?.portfolio_value)}
            hint="Broker portfolio value"
          />
          <StatTile
            label="Last equity"
            value={formatMoney(account?.last_equity)}
            hint="Previous session close"
          />
          <StatTile
            label="Long market value"
            value={formatMoney(account?.long_market_value)}
            hint="Current long exposure"
          />
          <StatTile
            label="Short market value"
            value={formatMoney(account?.short_market_value)}
            hint="Short selling is disabled"
          />
          <StatTile
            label="Account status"
            value={account?.status ?? '—'}
            hint={`${account?.currency ?? 'USD'} · ${account?.source === 'snapshot' ? 'snapshot fallback' : 'live broker data'}`}
            tone={account?.source === 'snapshot' ? 'warning' : 'positive'}
          />
        </div>
      </Panel>

      {history.isLoading ? (
        <LoadingPanel rows={5} label="Loading risk utilization" />
      ) : (
        <RiskGuardrails
          config={config}
          account={account}
          positions={positions.data?.positions ?? []}
          history={history.data?.points}
        />
      )}

      <div className="config-grid">
        <Panel title="Active AI model" subtitle="Loaded from D1 on every cycle">
          {llm.isLoading ? (
            <LoadingPanel rows={4} />
          ) : llm.isError ? (
            <ErrorState message={llm.error?.message} onRetry={() => llm.refetch()} />
          ) : llm.data ? (
            <div className="config-list">
              <div>
                <span>Display name</span>
                <strong>{llm.data.display_name}</strong>
              </div>
              <div>
                <span>Provider</span>
                <strong>{llm.data.provider_id}</strong>
              </div>
              <div>
                <span>Model ID</span>
                <strong className="mono">{llm.data.model_id}</strong>
              </div>
              <div>
                <span>Base URL</span>
                <strong className="mono config-url">{llm.data.base_url}</strong>
              </div>
              <div>
                <span>Secret alias</span>
                <strong className="mono">{llm.data.api_key_secret_name}</strong>
              </div>
              <div>
                <span>Credential</span>
                <strong>
                  <StatusPill tone={llm.data.credential_configured ? 'positive' : 'negative'}>
                    {llm.data.credential_configured ? 'Configured' : 'Missing'}
                  </StatusPill>
                </strong>
              </div>
              <div>
                <span>Temperature</span>
                <strong>{llm.data.temperature}</strong>
              </div>
              <div>
                <span>Max output tokens</span>
                <strong>{llm.data.max_output_tokens}</strong>
              </div>
              <div>
                <span>Timeout</span>
                <strong>{llm.data.timeout_seconds}s</strong>
              </div>
            </div>
          ) : null}
          <div className="panel-note">
            <Cpu size={14} /> Change models directly in the D1 `llm_config` table. No deploy is
            required.
          </div>
        </Panel>

        <Panel title="Risk envelope" subtitle="Enforced independently of the model">
          {tradingConfig.isLoading ? (
            <LoadingPanel rows={7} />
          ) : tradingConfig.isError ? (
            <ErrorState
              message={tradingConfig.error?.message}
              onRetry={() => tradingConfig.refetch()}
            />
          ) : config ? (
            <>
              <div className="config-list config-list--two-column">
                <div>
                  <span>Starting equity</span>
                  <strong>{formatMoney(Number(config.initial_equity_usd))}</strong>
                </div>
                <div>
                  <span>Target equity</span>
                  <strong>{formatMoney(Number(config.target_equity_usd))}</strong>
                </div>
                <div>
                  <span>Max stock allocation</span>
                  <strong>
                    {formatPercent(
                      unsignedPercentFromFraction(config.max_position_percentage),
                      { signed: false, digits: 1 },
                    )}
                  </strong>
                </div>
                <div>
                  <span>Max portfolio exposure</span>
                  <strong>
                    {formatPercent(
                      unsignedPercentFromFraction(config.max_portfolio_exposure),
                      { signed: false, digits: 1 },
                    )}
                  </strong>
                </div>
                <div>
                  <span>Max daily loss</span>
                  <strong>
                    {formatPercent(
                      unsignedPercentFromFraction(config.max_daily_loss_percentage),
                      { signed: false, digits: 1 },
                    )}
                  </strong>
                </div>
                <div>
                  <span>Max drawdown</span>
                  <strong>
                    {formatPercent(
                      unsignedPercentFromFraction(config.max_drawdown_percentage),
                      { signed: false, digits: 1 },
                    )}
                  </strong>
                </div>
                <div>
                  <span>Max open positions</span>
                  <strong>{config.max_open_positions}</strong>
                </div>
                <div>
                  <span>Max order size</span>
                  <strong>{formatMoney(Number(config.max_order_notional_usd))}</strong>
                </div>
                <div>
                  <span>Minimum cash reserve</span>
                  <strong>
                    {formatPercent(
                      unsignedPercentFromFraction(config.min_cash_reserve_percentage),
                      { signed: false, digits: 1 },
                    )}
                  </strong>
                </div>
                <div>
                  <span>Duplicate-order window</span>
                  <strong>{config.duplicate_order_window_minutes} min</strong>
                </div>
                <div>
                  <span>Target window</span>
                  <strong>{config.target_period_days} days</strong>
                </div>
                <div>
                  <span>Market timezone</span>
                  <strong>{config.market_timezone}</strong>
                </div>
                <div>
                  <span>Last cycle</span>
                  <strong>{formatDateTime(config.last_cycle_at)}</strong>
                </div>
                <div>
                  <span>Config updated</span>
                  <strong>{formatDate(config.updated_at)}</strong>
                </div>
              </div>
              <div className="watchlist-strip">
                <span>Watchlist</span>
                <div>
                  {config.watchlist.map((symbol) => (
                    <span key={symbol}>{symbol}</span>
                  ))}
                </div>
              </div>
            </>
          ) : null}
          <div className="panel-note">
            <CheckCircle2 size={14} /> LLM output is advisory only. The risk engine can reject any
            proposal.
          </div>
        </Panel>
      </div>

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction === 'pause'
            ? 'Pause automated trading?'
            : confirmAction === 'resume'
              ? 'Resume automated trading?'
              : 'Run a manual trading cycle?'
        }
        description={
          confirmAction === 'pause' ? (
            <>
              This immediately activates the global kill switch. No new orders will be submitted
              by the autonomous engine. Existing Alpaca orders are not cancelled automatically.
            </>
          ) : confirmAction === 'resume' ? (
            <>
              The backend will verify the Alpaca paper account, active LLM configuration and
              starting-balance integrity before enabling orders. Confirm that you want the AI to
              trade the paper account autonomously.
            </>
          ) : (
            <>
              This starts a full AI analysis immediately, independent of the decision interval.
              It will use the active model and may submit risk-approved paper orders if the market
              is open.
            </>
          )
        }
        confirmLabel={
          confirmAction === 'pause'
            ? 'Pause automation'
            : confirmAction === 'resume'
              ? 'Verify and resume'
              : 'Start manual cycle'
        }
        tone={confirmAction === 'pause' ? 'danger' : 'primary'}
        icon={
          confirmAction === 'pause' ? (
            <ShieldAlert size={22} />
          ) : confirmAction === 'resume' ? (
            <ShieldCheck size={22} />
          ) : (
            <Zap size={22} />
          )
        }
        pending={runningAction !== null || pending}
        onConfirm={() => void onConfirm()}
        onCancel={close}
      />
    </div>
  )
}
