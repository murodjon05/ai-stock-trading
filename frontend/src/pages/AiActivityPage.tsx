import { useMemo, useState } from 'react'
import { BrainCircuit, Loader2, ShieldCheck } from 'lucide-react'
import { useRunFeed } from '../api/queries'
import { RunCard } from '../components/RunCard'
import {
  EmptyState,
  ErrorState,
  LoadingPanel,
  PageHeader,
  Panel,
  StatusPill,
} from '../components/ui'
import type { RunStatus } from '../api/types'

type FilterValue = 'all' | RunStatus
const filters: Array<{ value: FilterValue; label: string }> = [
  { value: 'all', label: 'All runs' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
  { value: 'skipped', label: 'Skipped' },
]

export function AiActivityPage() {
  const [filter, setFilter] = useState<FilterValue>('all')
  const runs = useRunFeed()
  const allRuns = useMemo(
    () => runs.data?.pages.flatMap((page) => page.runs) ?? [],
    [runs.data],
  )
  const visibleRuns = useMemo(
    () => (filter === 'all' ? allRuns : allRuns.filter((run) => run.status === filter)),
    [allRuns, filter],
  )

  const completed = allRuns.filter((run) => run.status === 'completed').length
  const failed = allRuns.filter((run) => run.status === 'failed').length
  const skipped = allRuns.filter((run) => run.status === 'skipped').length
  const totalDecisions = allRuns.reduce(
    (total, run) => total + run.decisions.length,
    0,
  )
  const totalOrders = allRuns.reduce((total, run) => total + run.orders.length, 0)
  const allDecisions = allRuns.flatMap((run) => run.decisions)
  const rejected = allDecisions.filter((decision) => decision.risk_status === 'rejected').length
  const approved = allDecisions.filter((decision) => decision.risk_status === 'approved').length
  const averageConfidence = allDecisions.length
    ? (allDecisions.reduce((total, decision) => total + decision.confidence, 0) /
        allDecisions.length) *
      100
    : null

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Decision intelligence"
        title="AI activity"
        description="A chronological audit trail of every AI execution, including HOLD decisions, rejected proposals and independent risk checks. All times are shown in Tashkent (UZT)."
        actions={
          <StatusPill tone="info">
            <BrainCircuit size={13} /> {allRuns.length || '—'} loaded
          </StatusPill>
        }
      />

      <div className="activity-metrics">
        <div>
          <span>Completed</span>
          <strong className="positive">{completed}</strong>
        </div>
        <div>
          <span>Failed</span>
          <strong className={failed ? 'negative' : ''}>{failed}</strong>
        </div>
        <div>
          <span>Skipped</span>
          <strong className={skipped ? 'muted' : ''}>{skipped}</strong>
        </div>
        <div>
          <span>Decisions recorded</span>
          <strong>{totalDecisions}</strong>
        </div>
        <div>
          <span>Orders submitted</span>
          <strong>{totalOrders}</strong>
        </div>
        <div>
          <span>Risk rejected</span>
          <strong className={rejected ? 'negative' : ''}>{rejected}</strong>
        </div>
        <div>
          <span>Risk approved</span>
          <strong className={approved ? 'positive' : ''}>{approved}</strong>
        </div>
        <div>
          <span>Avg. confidence</span>
          <strong>
            {averageConfidence === null
              ? '—'
              : `${Math.round(averageConfidence)}%`}
          </strong>
        </div>
      </div>
      <div className="activity-note">
        <ShieldCheck size={15} /> Summaries only: short model explanations are stored; hidden
        chain-of-thought is never requested or displayed.
      </div>

      <Panel
        title="Execution feed"
        subtitle="The model's concise explanation is displayed; hidden chain-of-thought is neither requested nor shown."
        action={
          <div className="filter-pills" role="group" aria-label="Filter AI runs">
            {filters.map((item) => (
              <button
                key={item.value}
                type="button"
                className={filter === item.value ? 'is-active' : ''}
                onClick={() => setFilter(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
        }
      >
        {runs.isLoading ? (
          <div className="run-list">
            {Array.from({ length: 3 }).map((_, index) => (
              <LoadingPanel key={index} rows={6} label="Loading AI execution" />
            ))}
          </div>
        ) : runs.isError ? (
          <ErrorState
            title="AI activity unavailable"
            message={runs.error?.message}
            onRetry={() => runs.refetch()}
          />
        ) : !visibleRuns.length ? (
          <EmptyState
            title={filter === 'all' ? 'No AI executions yet' : `No ${filter} executions`}
            message={
              filter === 'all'
                ? 'The first run will appear after trading is enabled and the market is open.'
                : 'Change the status filter to inspect other executions.'
            }
          />
        ) : (
          <>
            <div className="run-list">
              {visibleRuns.map((run, index) => (
                <RunCard
                  key={run.id}
                  run={run}
                  defaultExpanded={index === 0 && filter === 'all'}
                />
              ))}
            </div>
            {runs.hasNextPage && filter === 'all' && (
              <div className="load-more">
                <button
                  type="button"
                  className="button button--ghost"
                  onClick={() => void runs.fetchNextPage()}
                  disabled={runs.isFetchingNextPage}
                >
                  {runs.isFetchingNextPage ? (
                    <Loader2 size={15} className="spin" />
                  ) : (
                    <BrainCircuit size={15} />
                  )}
                  {runs.isFetchingNextPage ? 'Loading older runs' : 'Load older runs'}
                </button>
              </div>
            )}
          </>
        )}
      </Panel>
    </div>
  )
}
