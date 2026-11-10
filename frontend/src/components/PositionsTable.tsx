import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import type { Position } from '../api/types'
import { formatMoney, formatPercent, formatQuantity } from '../lib/format'
import { EmptyState } from './ui'

export function PositionsTable({ positions }: { positions: Position[] }) {
  if (!positions.length) {
    return (
      <EmptyState
        title="No open positions"
        message="The AI is currently holding cash. New positions will appear here after risk-approved orders fill."
      />
    )
  }

  return (
    <div className="table-wrap">
      <table className="data-table positions-table">
        <thead>
          <tr>
            <th>Symbol</th>
            <th className="numeric">Quantity</th>
            <th className="numeric">Avg entry</th>
            <th className="numeric">Last</th>
            <th className="numeric">Market value</th>
            <th className="numeric">Cost basis</th>
            <th className="numeric">Today</th>
            <th className="numeric">Unrealized P/L</th>
            <th className="numeric">Return</th>
            <th className="numeric">Weight</th>
            <th aria-label="Open chart" />
          </tr>
        </thead>
        <tbody>
          {positions.map((position) => (
            <tr key={position.symbol}>
              <td>
                <Link to={`/stock/${position.symbol}`} className="symbol-cell">
                  <span className="symbol-tile">{position.symbol.slice(0, 2)}</span>
                  <span>
                    <strong>{position.symbol}</strong>
                    <small>{position.company_name}</small>
                  </span>
                </Link>
              </td>
              <td className="numeric mono">{formatQuantity(position.quantity)}</td>
              <td className="numeric mono">{formatMoney(position.average_entry_price)}</td>
              <td className="numeric mono">{formatMoney(position.current_price)}</td>
              <td className="numeric mono">{formatMoney(position.market_value)}</td>
              <td className="numeric mono">{formatMoney(position.cost_basis)}</td>
              <td
                className={`numeric mono ${
                  position.change_today_percentage >= 0 ? 'positive' : 'negative'
                }`}
              >
                {formatPercent(position.change_today_percentage)}
              </td>
              <td
                className={`numeric mono ${position.unrealized_pl >= 0 ? 'positive' : 'negative'}`}
              >
                {formatMoney(position.unrealized_pl, { signed: true })}
              </td>
              <td
                className={`numeric mono ${position.unrealized_pl_percentage >= 0 ? 'positive' : 'negative'}`}
              >
                {formatPercent(position.unrealized_pl_percentage)}
              </td>
              <td className="numeric">
                <span className="weight-bar">
                  <span style={{ width: `${Math.min(100, position.allocation_percentage)}%` }} />
                </span>
                <span className="mono weight-label">
                  {formatPercent(position.allocation_percentage, { signed: false, digits: 1 })}
                </span>
              </td>
              <td className="numeric">
                <Link to={`/stock/${position.symbol}`} className="icon-link" aria-label={`Open ${position.symbol}`}>
                  <ArrowUpRight size={15} />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
