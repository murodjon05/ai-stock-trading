import { Fragment, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Order } from '../api/types'
import {
  formatDateTime,
  formatMoney,
  formatPercent,
  formatQuantity,
  formatShortDateTime,
  titleCase,
} from '../lib/format'
import { EmptyState, StatusPill } from './ui'

function orderTone(status: string) {
  switch (status.toLowerCase()) {
    case 'filled':
      return 'positive' as const
    case 'rejected':
    case 'canceled':
    case 'expired':
    case 'submit_failed':
      return 'negative' as const
    case 'submission_uncertain':
    case 'partially_filled':
      return 'warning' as const
    case 'new':
    case 'accepted':
    case 'pending_new':
    case 'pending_submit':
      return 'info' as const
    default:
      return 'neutral' as const
  }
}

export function OrderTable({ orders }: { orders: Order[] }) {
  const [expandedId, setExpandedId] = useState<string | null>(null)

  if (!orders.length) {
    return (
      <EmptyState
        title="No orders found"
        message="Orders appear here after the AI proposes a trade and the risk engine approves it."
      />
    )
  }

  return (
    <div className="table-wrap">
      <table className="data-table orders-table">
        <thead>
          <tr>
            <th scope="col">Submitted</th>
            <th scope="col">Symbol</th>
            <th scope="col">Side</th>
            <th scope="col" className="numeric">Quantity</th>
            <th scope="col" className="numeric">Notional</th>
            <th scope="col">Status</th>
            <th scope="col" className="numeric">Fill price</th>
            <th scope="col" className="numeric">Realized P/L</th>
            <th scope="col" aria-label="Order details" />
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => {
            const expanded = expandedId === order.id
            return (
              <Fragment key={order.id}>
                <tr className={expanded ? 'is-expanded' : ''}>
                  <td className="muted">
                    {formatShortDateTime(order.submitted_at ?? order.created_at)}
                  </td>
                  <td>
                    <strong className="mono">{order.symbol}</strong>
                  </td>
                  <td>
                    <span className={`side side--${order.side.toLowerCase()}`}>
                      {order.side}
                    </span>
                  </td>
                  <td className="numeric mono">{formatQuantity(order.quantity)}</td>
                  <td className="numeric mono">{formatMoney(order.notional)}</td>
                  <td>
                    <StatusPill tone={orderTone(order.status)}>
                      {titleCase(order.status)}
                    </StatusPill>
                  </td>
                  <td className="numeric mono">
                    {order.filled_avg_price ? formatMoney(order.filled_avg_price) : '—'}
                  </td>
                  <td
                    className={`numeric mono ${
                      order.realized_pl === null
                        ? ''
                        : order.realized_pl >= 0
                          ? 'positive'
                          : 'negative'
                    }`}
                  >
                    {order.realized_pl === null
                      ? '—'
                      : `${formatMoney(order.realized_pl, { signed: true })}${
                          order.realized_pl_percentage !== null
                            ? ` (${formatPercent(order.realized_pl_percentage)})`
                            : ''
                        }`}
                  </td>
                  <td className="numeric">
                    <button
                      type="button"
                      className="order-expand"
                      aria-label={`${expanded ? 'Hide' : 'View'} order details for ${order.symbol}`}
                      aria-expanded={expanded}
                      onClick={() => setExpandedId(expanded ? null : order.id)}
                    >
                      <ChevronDown size={15} className={expanded ? 'chevron-up' : ''} />
                    </button>
                  </td>
                </tr>
                {expanded && (
                  <tr className="order-details-row">
                    <td colSpan={9}>
                      <div className="order-details">
                        <div>
                          <span>Order type</span>
                          <strong>{titleCase(order.order_type)}</strong>
                        </div>
                        <div>
                          <span>Filled quantity</span>
                          <strong className="mono">
                            {formatQuantity(order.filled_quantity)}
                          </strong>
                        </div>
                        <div>
                          <span>Filled at</span>
                          <strong>{formatDateTime(order.filled_at)}</strong>
                        </div>
                        <div>
                          <span>Run ID</span>
                          <strong className="mono">{order.run_id}</strong>
                        </div>
                        <div>
                          <span>Decision ID</span>
                          <strong className="mono">{order.decision_id ?? '—'}</strong>
                        </div>
                        <div>
                          <span>Client order ID</span>
                          <strong className="mono">{order.client_order_id}</strong>
                        </div>
                        <div>
                          <span>Alpaca order ID</span>
                          <strong className="mono">{order.alpaca_order_id ?? '—'}</strong>
                        </div>
                        <div>
                          <span>Filled notional</span>
                          <strong className="mono">
                            {order.filled_avg_price && order.filled_quantity
                              ? formatMoney(order.filled_avg_price * order.filled_quantity)
                              : '—'}
                          </strong>
                        </div>
                        {order.error_message && (
                          <div className="order-details__error">
                            <span>Broker message</span>
                            <strong>{order.error_message}</strong>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
