import { Wallet } from 'lucide-react'
import type { AccountSummary } from '../api/types'
import { formatMoney, formatPercent } from '../lib/format'
import { Panel } from './ui'

export function AllocationPanel({
  account,
  className = '',
}: {
  account: AccountSummary | null | undefined
  className?: string
}) {
  const equity = account?.equity ?? 0
  const invested = account?.long_market_value ?? 0
  const cash = account?.cash ?? 0
  const investedPercentage = equity > 0 ? (invested / equity) * 100 : 0
  const cashPercentage = equity > 0 ? (cash / equity) * 100 : 0

  return (
    <Panel
      className={className}
      title="Capital allocation"
      subtitle="Where the paper account's capital currently sits."
    >
      <div className="allocation-bar" aria-hidden="true">
        <span className="allocation-bar__invested" style={{ width: `${investedPercentage}%` }} />
        <span className="allocation-bar__cash" style={{ width: `${cashPercentage}%` }} />
      </div>
      <div className="allocation-legend">
        <span>
          <i className="allocation-dot allocation-dot--invested" />
          Invested <strong>{formatPercent(investedPercentage, { signed: false, digits: 1 })}</strong>
        </span>
        <span>
          <i className="allocation-dot allocation-dot--cash" />
          Cash <strong>{formatPercent(cashPercentage, { signed: false, digits: 1 })}</strong>
        </span>
      </div>
      <div className="allocation-rows">
        <div>
          <span>Cash balance</span>
          <strong>{formatMoney(account?.cash)}</strong>
        </div>
        <div>
          <span>Invested at market</span>
          <strong>{formatMoney(account?.long_market_value)}</strong>
        </div>
        <div>
          <span>Buying power</span>
          <strong>{formatMoney(account?.buying_power)}</strong>
        </div>
        <div>
          <span>Total equity</span>
          <strong>{formatMoney(account?.equity)}</strong>
        </div>
      </div>
      <div className="panel-note">
        <Wallet size={14} /> Buying power can exceed cash while existing positions remain open.
      </div>
    </Panel>
  )
}
