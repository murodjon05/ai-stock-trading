import { ShieldCheck } from 'lucide-react'
import type { AccountSummary, HistoryPoint, Position, TradingConfig } from '../api/types'
import { computeRiskUsage } from '../lib/analytics'
import { Meter, Panel } from './ui'

export function RiskMeters({
  config,
  account,
  positions,
  history,
}: {
  config: TradingConfig | undefined
  account: AccountSummary | null | undefined
  positions: Position[]
  history?: HistoryPoint[]
}) {
  const peakEquity = history?.length
    ? Math.max(...history.map((point) => point.equity))
    : null
  const usage = computeRiskUsage({ config, account, positions, peakEquity })

  if (!usage.length) {
    return (
      <p className="muted-block">
        Risk utilization appears when the trading configuration and live account are
        available.
      </p>
    )
  }

  return (
    <div className="meter-list">
      {usage.map((item) => (
        <Meter
          key={item.key}
          label={item.label}
          value={item.value}
          limit={item.limit}
          ratio={item.ratio}
          tone={item.tone}
        />
      ))}
    </div>
  )
}

export function RiskGuardrails({
  config,
  account,
  positions,
  history,
}: {
  config: TradingConfig | undefined
  account: AccountSummary | null | undefined
  positions: Position[]
  history?: HistoryPoint[]
}) {
  return (
    <Panel
      title="Risk guardrails"
      subtitle="How much of each independent limit is currently in use."
    >
      <RiskMeters config={config} account={account} positions={positions} history={history} />
      <div className="panel-note">
        <ShieldCheck size={14} /> The risk engine evaluates these limits independently of the AI.
        A proposal can always be rejected.
      </div>
    </Panel>
  )
}
