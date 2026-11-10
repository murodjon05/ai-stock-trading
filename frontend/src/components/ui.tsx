import type { ReactNode } from 'react'
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react'
import { clamp } from '../lib/format'

type Tone = 'positive' | 'negative' | 'warning' | 'neutral' | 'info' | 'violet'

export function StatusPill({
  children,
  tone = 'neutral',
  dot = true,
}: {
  children: ReactNode
  tone?: Tone
  dot?: boolean
}) {
  return (
    <span className={`status-pill status-pill--${tone}`}>
      {dot && <span className="status-pill__dot" aria-hidden="true" />}
      {children}
    </span>
  )
}

export function MetricCard({
  label,
  value,
  hint,
  delta,
  icon,
  tone = 'neutral',
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  delta?: ReactNode
  icon?: ReactNode
  tone?: Tone
}) {
  return (
    <section className={`metric-card metric-card--${tone}`}>
      <div className="metric-card__top">
        <span className="metric-card__label">{label}</span>
        {icon && <span className="metric-card__icon">{icon}</span>}
      </div>
      <div className="metric-card__value">{value}</div>
      <div className="metric-card__footer">
        {delta && <span className="metric-card__delta">{delta}</span>}
        {hint && <span className="metric-card__hint">{hint}</span>}
      </div>
    </section>
  )
}

export function StatTile({
  label,
  value,
  hint,
  icon,
  tone = 'neutral',
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  icon?: ReactNode
  tone?: Tone
}) {
  return (
    <div className={`stat-tile stat-tile--${tone}`}>
      <div className="stat-tile__label">
        {icon && <span className="stat-tile__icon">{icon}</span>}
        <span>{label}</span>
      </div>
      <strong className="stat-tile__value">{value}</strong>
      {hint && <small className="stat-tile__hint">{hint}</small>}
    </div>
  )
}

export function Meter({
  label,
  value,
  limit,
  ratio,
  tone = 'positive',
}: {
  label: string
  value: string
  limit: string
  ratio: number
  tone?: Tone
}) {
  const width = clamp(ratio * 100)
  return (
    <div className="meter">
      <div className="meter__top">
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <div
        className={`meter__track meter__track--${tone}`}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(width)}
      >
        <span style={{ width: `${width}%` }} />
      </div>
      <div className="meter__meta">
        <span>{limit}</span>
        <small>{Math.round(ratio * 100)}% of limit</small>
      </div>
    </div>
  )
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  compact = false,
}: {
  eyebrow?: string
  title: string
  description?: string
  actions?: ReactNode
  compact?: boolean
}) {
  return (
    <header className={`page-header ${compact ? 'page-header--compact' : ''}`.trim()}>
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </header>
  )
}

export function Panel({
  children,
  className = '',
  title,
  subtitle,
  action,
}: {
  children: ReactNode
  className?: string
  title?: string
  subtitle?: string
  action?: ReactNode
}) {
  return (
    <section className={`panel ${className}`.trim()}>
      {(title || action) && (
        <header className="panel__header">
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          {action && <div className="panel__action">{action}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

export function ProgressBar({
  value,
  tone = 'positive',
  label,
}: {
  value: number
  tone?: Tone
  label?: string
}) {
  const width = Math.min(100, Math.max(0, value))
  return (
    <div
      className={`progress progress--${tone}`}
      role="progressbar"
      aria-label={label ?? 'Progress'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(width)}
    >
      <span style={{ width: `${width}%` }} />
    </div>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <span className={`skeleton ${className}`.trim()} aria-hidden="true" />
}

export function LoadingPanel({
  rows = 4,
  label = 'Loading',
}: {
  rows?: number
  label?: string
}) {
  return (
    <div className="loading-panel" role="status" aria-label={label}>
      <div className="loading-panel__header">
        <Skeleton className="skeleton--line skeleton--title" />
        <Skeleton className="skeleton--pill" />
      </div>
      {Array.from({ length: rows }).map((_, index) => (
        <Skeleton key={index} className="skeleton--line" />
      ))}
    </div>
  )
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
}: {
  title?: string
  message?: string
  onRetry?: () => void
}) {
  return (
    <div className="state-card state-card--error" role="alert">
      <span className="state-card__icon">
        <AlertTriangle size={20} />
      </span>
      <div>
        <h3>{title}</h3>
        <p>{message ?? 'The request could not be completed. Try again shortly.'}</p>
        {onRetry && (
          <button type="button" className="button button--small button--ghost" onClick={onRetry}>
            <RefreshCw size={14} /> Retry
          </button>
        )}
      </div>
    </div>
  )
}

export function EmptyState({
  title,
  message,
  action,
}: {
  title: string
  message: string
  action?: ReactNode
}) {
  return (
    <div className="state-card">
      <span className="state-card__icon">
        <Inbox size={20} />
      </span>
      <div>
        <h3>{title}</h3>
        <p>{message}</p>
        {action}
      </div>
    </div>
  )
}
