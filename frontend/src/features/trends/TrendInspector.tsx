import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { CrowdingTag } from '@/components/shared/CrowdingTag'
import { HelpTip } from '@/components/shared/HelpTip'
import { ScorePill } from '@/components/shared/ScorePill'
import { ArrowsClockwiseIcon, LinkIcon, SparkleIcon, XIcon } from '@/lib/icons'
import { TREND_WORKFLOW_STATUS_KEYS, trendWorkflowMeta } from '@/lib/labels'
import { safeUrl } from '@/lib/safe-url'
import { SCORE_HELP, SCORE_LABELS } from '@/lib/scores'
import { cn } from '@/lib/utils'
import {
  deleteTrend,
  fetchTrend,
  rescoreTrend,
  updateTrendWorkflowStatus,
  type TrendDetail,
} from './api'
import { FormatPickerDialog } from './FormatPickerDialog'
import type { Trend } from './types'

interface Props {
  trendId: number
  onClose: () => void
  onStatusChange: (id: number, status: Trend['workflow_status']) => void
  onDeleted: (id: number) => void
}

const DIMENSIONS = [
  'usefulness',
  'novelty',
  'freshness',
  'momentum',
  'relevance',
  'focus',
  'saturation',
] as const

/** Everything known about one trend, beside the list it was picked from. */
export function TrendInspector({ trendId, onClose, onStatusChange, onDeleted }: Props) {
  const navigate = useNavigate()
  const [trend, setTrend] = useState<TrendDetail | null>(null)
  const [failed, setFailed] = useState(false)
  const [rescoring, setRescoring] = useState(false)
  const [savingStatus, setSavingStatus] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    // Ignore a slow response for a trend the user has already moved past.
    let current = true
    setTrend(null)
    setFailed(false)

    fetchTrend(trendId)
      .then((detail) => current && setTrend(detail))
      .catch(() => current && setFailed(true))

    return () => {
      current = false
    }
  }, [trendId])

  function handleRescore() {
    setRescoring(true)
    rescoreTrend(trendId)
      .then(() =>
        toast.success('Score refresh queued.', {
          action: { label: 'View run', onClick: () => navigate('/jobs') },
        }),
      )
      .catch((err: Error) => toast.error(err.message || 'Score refresh failed.'))
      .finally(() => setRescoring(false))
  }

  function handleStatus(status: Trend['workflow_status']) {
    setSavingStatus(true)
    updateTrendWorkflowStatus(trendId, status)
      .then((res) => {
        setTrend((prev) => (prev ? { ...prev, workflow_status: res.data.workflow_status } : prev))
        onStatusChange(trendId, res.data.workflow_status)
        toast.success(res.message)
      })
      .catch(() => toast.error('Could not update the trend status.'))
      .finally(() => setSavingStatus(false))
  }

  function handleDelete() {
    setDeleting(true)
    deleteTrend(trendId)
      .then(() => {
        toast.success('Trend removed. Its mentions can group into new trends.')
        setConfirmDelete(false)
        onDeleted(trendId)
      })
      .catch((err: Error) => toast.error(err.message || 'Remove failed.'))
      .finally(() => setDeleting(false))
  }

  if (failed) {
    return (
      <div className="flex flex-col items-start gap-3 p-5">
        <p className="text-sm">This trend could not be loaded. It may have been removed.</p>
        <Button size="sm" variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    )
  }

  if (!trend) {
    return (
      <div className="space-y-4 p-5" aria-busy>
        <Skeleton className="h-6 w-4/5" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="space-y-3 border-b border-border p-5">
        <div className="flex items-start gap-3">
          <ScorePill score={trend.scores.trend} className="mt-0.5" />
          <h2 className="min-w-0 flex-1 text-lg leading-snug font-semibold tracking-tight [overflow-wrap:anywhere]">
            {trend.title}
          </h2>
          <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={onClose}>
            <XIcon className="size-4" />
          </Button>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <CrowdingTag saturation={trend.scores.saturation} />
          <span>{trend.category?.name ?? 'General'}</span>
          <span>
            {trend.item_count} mention{trend.item_count === 1 ? '' : 's'}
          </span>
          {trend.first_seen_at ? (
            <span>first seen {new Date(trend.first_seen_at).toLocaleDateString()}</span>
          ) : null}
        </p>

        {/* Set by hand; automation never changes it. */}
        <div
          role="group"
          aria-label="Your status for this trend"
          className="flex w-full gap-0.5 rounded-md bg-surface-muted p-0.5"
        >
          {TREND_WORKFLOW_STATUS_KEYS.map((key) => {
            const meta = trendWorkflowMeta(key)
            const active = trend.workflow_status === key

            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                disabled={savingStatus}
                title={meta.description}
                onClick={() => !active && handleStatus(key)}
                className={cn(
                  'h-8 flex-1 rounded-sm text-sm font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                  active
                    ? 'bg-surface text-foreground shadow-[0_1px_2px_rgb(18_33_27/0.14)] dark:bg-popover'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {meta.label}
              </button>
            )
          })}
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-5">
        {trend.summary ? (
          <p className="text-sm leading-relaxed [overflow-wrap:anywhere]">{trend.summary}</p>
        ) : null}

        <section className="space-y-2.5">
          <h3 className="text-sm font-semibold">Why it scored this way</h3>
          <dl className="space-y-2">
            {DIMENSIONS.map((key) => {
              const value = trend.scores[key] ?? 0

              return (
                <div key={key} className="flex items-center gap-3">
                  <dt className="flex w-32 shrink-0 items-center gap-1 text-sm text-muted-foreground">
                    {SCORE_LABELS[key]}
                    <HelpTip text={SCORE_HELP[key]} />
                  </dt>
                  <dd className="flex min-w-0 flex-1 items-center gap-3">
                    <Progress
                      value={value}
                      aria-label={SCORE_LABELS[key]}
                      className={cn(
                        'min-w-0 flex-1',
                        key === 'saturation' && '[&>[data-slot=progress-indicator]]:bg-map-rest',
                      )}
                    />
                    <span className="w-7 text-right text-sm">{Math.round(value)}</span>
                  </dd>
                </div>
              )
            })}
          </dl>
        </section>

        {trend.sources.length > 0 ? (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Where it was mentioned</h3>
            <ul className="-mx-2">
              {trend.sources.slice(0, 8).map((source, i) => {
                const href = safeUrl(source.url)
                const reach =
                  source.metrics.points ??
                  source.metrics.stars ??
                  source.metrics.score ??
                  source.metrics.reactions
                const content = (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm leading-snug [overflow-wrap:anywhere]">
                        {source.title ?? 'Untitled'}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {source.source ?? 'Unknown source'}
                        {reach !== undefined ? `, ${reach.toLocaleString()} points` : ''}
                      </span>
                    </span>
                    {href ? <LinkIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : null}
                  </>
                )

                return (
                  <li key={i}>
                    {href ? (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-start gap-3 rounded-md px-2 py-2 transition-colors duration-150 hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {content}
                      </a>
                    ) : (
                      <div className="flex items-start gap-3 px-2 py-2">{content}</div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ) : null}

        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5 text-muted-foreground hover:text-danger"
          onClick={() => setConfirmDelete(true)}
        >
          Remove this trend
        </Button>
      </div>

      <footer className="flex gap-2 border-t border-border p-4">
        <Button className="flex-1" onClick={() => setPickerOpen(true)}>
          <SparkleIcon className="size-4" />
          Write a post
        </Button>
        <Button variant="outline" onClick={handleRescore} disabled={rescoring}>
          <ArrowsClockwiseIcon className={cn('size-4', rescoring && 'animate-spin')} />
          Rescore
        </Button>
      </footer>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Remove this trend?"
        description={`It disappears from every list. Its ${trend.item_count} mentions can group into new trends, and posts already written stay in Studio.`}
        confirmLabel="Remove trend"
        onConfirm={handleDelete}
        loading={deleting}
      />
      <FormatPickerDialog trendId={trendId} open={pickerOpen} onOpenChange={setPickerOpen} />
    </div>
  )
}
