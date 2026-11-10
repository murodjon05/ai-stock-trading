import { useState } from 'react'
import { BrainCircuit, ChevronDown, Clock3, Cpu, Radio, ScrollText } from 'lucide-react'
import type { AiRun, RunStatus } from '../api/types'
import { formatDateTime, formatDuration, formatRelative, titleCase } from '../lib/format'
import { DecisionCard } from './DecisionCard'
import { OrderTable } from './OrderTable'
import { RunContextPanel } from './RunContextPanel'
import { StatusPill } from './ui'

function runTone(status: RunStatus) {
  switch (status) {
    case 'completed':
      return 'positive' as const
    case 'failed':
      return 'negative' as const
    case 'running':
      return 'info' as const
    default:
      return 'warning' as const
  }
}

export function RunCard({
  run,
  defaultExpanded = false,
  compact = false,
}: {
  run: AiRun
  defaultExpanded?: boolean
  compact?: boolean
}) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const buys = run.decisions.filter((decision) => decision.action === 'BUY').length
  const sells = run.decisions.filter((decision) => decision.action === 'SELL').length
  const holds = run.decisions.filter((decision) => decision.action === 'HOLD').length
  const approved = run.decisions.filter(
    (decision) => decision.risk_status === 'approved',
  ).length
  const rejected = run.decisions.filter(
    (decision) => decision.risk_status === 'rejected',
  ).length
  const provider = run.model.display_name ?? run.model.provider_id ?? 'Model unavailable'
  const providerLabel =
    run.model.provider_id && run.model.provider_id !== provider
      ? `${provider} · ${run.model.provider_id}`
      : provider

  return (
    <article className={`run-card ${compact ? 'run-card--compact' : ''}`}>
      <header className="run-card__header">
        <div className="run-card__title">
          <span className={`run-card__icon run-card__icon--${run.status}`}>
            <BrainCircuit size={18} />
          </span>
          <div>
            <div className="run-card__title-line">
              <h3>{formatDateTime(run.started_at)}</h3>
              <StatusPill tone={runTone(run.status)}>
                {titleCase(run.status)}
              </StatusPill>
            </div>
            <div className="run-card__meta">
              <span>
                <Cpu size={13} /> {providerLabel}
              </span>
              <span>
                <Radio size={13} /> {titleCase(run.trigger_type)}
              </span>
              <span>
                <Clock3 size={13} /> {formatRelative(run.started_at)}
              </span>
              <span>
                <Clock3 size={13} /> {formatDuration(run.started_at, run.completed_at)}
              </span>
              <span>
                <Radio size={13} /> Market {run.market_status ?? 'unknown'}
              </span>
            </div>
          </div>
        </div>
        <button
          type="button"
          className="button button--small button--ghost"
          onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded}
        >
          {expanded ? 'Hide analysis' : 'View analysis'}
          <ChevronDown size={14} className={expanded ? 'chevron-up' : ''} />
        </button>
      </header>

      {run.error_message && (
        <div className={`run-error ${run.status === 'failed' ? 'run-error--failed' : ''}`}>
          <strong>{run.status === 'failed' ? 'Execution failed' : 'Execution notice'}</strong>
          <span>{run.error_message}</span>
        </div>
      )}

      <div className="run-card__assessments">
        <div>
          <span>Market assessment</span>
          <p>{run.market_assessment ?? 'No assessment was returned for this run.'}</p>
        </div>
        <div>
          <span>Portfolio assessment</span>
          <p>{run.portfolio_assessment ?? 'No portfolio assessment was returned.'}</p>
        </div>
      </div>

      <div className="run-card__summary-row">
        <div className="run-counts">
          {buys > 0 && <span className="run-count run-count--buy">{buys} buy</span>}
          {sells > 0 && <span className="run-count run-count--sell">{sells} sell</span>}
          {holds > 0 && <span className="run-count run-count--hold">{holds} hold</span>}
          {approved > 0 && (
            <span className="run-count run-count--buy">{approved} approved</span>
          )}
          {rejected > 0 && (
            <span className="run-count run-count--sell">{rejected} rejected</span>
          )}
          {run.orders.length > 0 && (
            <span className="run-count">
              <ScrollText size={11} /> {run.orders.length} orders
            </span>
          )}
          {run.decisions.length === 0 && <span className="muted">No decisions recorded</span>}
        </div>
        <div className="run-symbols">
          {run.symbols_analyzed.slice(0, 8).map((symbol) => (
            <span key={symbol}>{symbol}</span>
          ))}
          {run.symbols_analyzed.length > 8 && (
            <span>+{run.symbols_analyzed.length - 8}</span>
          )}
        </div>
      </div>

      {expanded && (
        <div className="run-card__expanded">
          <div className="run-context-block">
            <div className="run-context-block__heading">
              <span>Market context captured at execution</span>
              <p>
                Indicators and quotes the model saw at decision time. This is a stored
                snapshot, not live market data.
              </p>
            </div>
            <RunContextPanel runId={run.id} />
          </div>

          {run.decisions.length > 0 ? (
            <div className="decision-list">
              {run.decisions.map((decision) => (
                <DecisionCard key={decision.id} decision={decision} />
              ))}
            </div>
          ) : (
            <p className="muted-block">
              This execution did not reach a validated AI decision. No orders were sent.
            </p>
          )}

          {run.orders.length > 0 && (
            <div className="run-orders">
              <h4>Orders from this cycle</h4>
              <OrderTable orders={run.orders} />
            </div>
          )}
        </div>
      )}
    </article>
  )
}
