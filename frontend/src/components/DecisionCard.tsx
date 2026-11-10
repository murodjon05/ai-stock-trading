import { ChevronDown, Newspaper } from 'lucide-react'
import { useState } from 'react'
import type { Decision } from '../api/types'
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPercent,
  titleCase,
} from '../lib/format'
import { StatusPill } from './ui'

function riskTone(status: Decision['risk_status']) {
  if (status === 'approved') return 'positive' as const
  if (status === 'rejected') return 'negative' as const
  return 'info' as const
}

export function DecisionCard({ decision }: { decision: Decision }) {
  const [open, setOpen] = useState(false)
  const evidence = decision.market_evidence?.market
  const risk = decision.market_evidence?.risk_limits
  const news = evidence?.recent_news ?? []

  return (
    <article className={`decision decision--${decision.action.toLowerCase()}`}>
      <button
        type="button"
        className="decision__header"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
      >
        <div className="decision__identity">
          <span className={`action-badge action-badge--${decision.action.toLowerCase()}`}>
            {decision.action}
          </span>
          <strong>{decision.symbol}</strong>
          <span className="decision__confidence">
            {Math.round(decision.confidence * 100)}% confidence
          </span>
        </div>
        <div className="decision__meta">
          {decision.action !== 'HOLD' && (
            <span className="mono">{formatMoney(decision.proposed_notional)}</span>
          )}
          <StatusPill tone={riskTone(decision.risk_status)}>
            {decision.risk_status === 'hold'
              ? 'No order'
              : decision.risk_status === 'approved'
                ? 'Risk approved'
                : 'Risk rejected'}
          </StatusPill>
          <ChevronDown size={16} className={open ? 'chevron-up' : ''} />
        </div>
      </button>
      <p className="decision__summary">{decision.summary}</p>

      {open && (
        <div className="decision__details">
          {decision.risk_reason && (
            <div className={`risk-callout risk-callout--${decision.risk_status}`}>
              <span>Independent risk check</span>
              <strong>{decision.risk_reason}</strong>
            </div>
          )}

          <div className="evidence-grid">
            {evidence && (
              <section>
                <h4>Market evidence</h4>
                <dl className="evidence-list">
                  <div>
                    <dt>Price</dt>
                    <dd>{formatMoney(evidence.price)}</dd>
                  </div>
                  <div>
                    <dt>Change</dt>
                    <dd
                      className={
                        (evidence.change_percentage ?? 0) >= 0 ? 'positive' : 'negative'
                      }
                    >
                      {formatPercent(evidence.change_percentage)}
                    </dd>
                  </div>
                  <div>
                    <dt>RSI 14</dt>
                    <dd>{formatNumber(evidence.rsi_14, { compact: false })}</dd>
                  </div>
                  <div>
                    <dt>Previous close</dt>
                    <dd>{formatMoney(evidence.previous_close)}</dd>
                  </div>
                  <div>
                    <dt>Day range</dt>
                    <dd>
                      {formatMoney(evidence.day_low)} – {formatMoney(evidence.day_high)}
                    </dd>
                  </div>
                  <div>
                    <dt>SMA 20</dt>
                    <dd>{formatMoney(evidence.sma_20)}</dd>
                  </div>
                  <div>
                    <dt>SMA 50</dt>
                    <dd>{formatMoney(evidence.sma_50)}</dd>
                  </div>
                  <div>
                    <dt>5d return</dt>
                    <dd>{formatPercent(evidence.return_5d_percentage)}</dd>
                  </div>
                  <div>
                    <dt>20d return</dt>
                    <dd>{formatPercent(evidence.return_20d_percentage)}</dd>
                  </div>
                  <div>
                    <dt>Volume</dt>
                    <dd>{formatNumber(evidence.volume, { compact: true })}</dd>
                  </div>
                  <div>
                    <dt>Avg volume 20d</dt>
                    <dd>{formatNumber(evidence.average_volume_20d, { compact: true })}</dd>
                  </div>
                  <div>
                    <dt>Relative volume</dt>
                    <dd>{formatNumber(evidence.relative_volume)}</dd>
                  </div>
                </dl>
              </section>
            )}

            <section>
              <h4>Supporting factors</h4>
              <FactorList
                title="Bullish"
                items={decision.bullish_factors}
                tone="positive"
              />
              <FactorList title="Bearish" items={decision.bearish_factors} tone="negative" />
              <FactorList title="Risks" items={decision.risks} tone="warning" />
            </section>

            {risk && (
              <section>
                <h4>Risk envelope</h4>
                <dl className="evidence-list evidence-list--compact">
                  {Object.entries(risk)
                    .filter(([key]) => key !== 'independent_risk_check')
                    .map(([key, value]) => (
                      <div key={key}>
                        <dt>{titleCase(key)}</dt>
                        <dd>{String(value)}</dd>
                      </div>
                    ))}
                </dl>
              </section>
            )}
          </div>

          <div className="decision-provenance">
            <span>Recorded {formatDateTime(decision.created_at)}</span>
            <span>{decision.model_display_name}</span>
            <span>
              {decision.provider_id} / {decision.model_id}
            </span>
          </div>

          {news.length > 0 && (
            <div className="headline-list">
              <h4>
                <Newspaper size={14} /> Headlines treated as untrusted data
              </h4>
              {news.map((item, index) => (
                <p key={`${item.headline}-${index}`}>
                  <span>{item.headline}</span>
                  <small>{item.source}</small>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  )
}

function FactorList({
  title,
  items,
  tone,
}: {
  title: string
  items: string[]
  tone: 'positive' | 'negative' | 'warning'
}) {
  if (!items.length) return null
  return (
    <div className={`factor-list factor-list--${tone}`}>
      <span>{title}</span>
      <ul>
        {items.map((item, index) => (
          <li key={`${item}-${index}`}>{item}</li>
        ))}
      </ul>
    </div>
  )
}
