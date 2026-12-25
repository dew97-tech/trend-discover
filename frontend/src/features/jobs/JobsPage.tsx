import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowsClockwiseIcon,
  CaretDownIcon,
  CaretRightIcon,
  CircleNotchIcon,
  PlayIcon,
  PulseIcon,
} from '@/lib/icons'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { CodeBlock } from '@/components/shared/CodeBlock'
import { EmptyState } from '@/components/shared/EmptyState'
import { FilterGroup } from '@/components/shared/FilterGroup'
import { PageHeader } from '@/components/shared/PageHeader'
import { Toolbar } from '@/components/shared/Toolbar'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ScheduleList } from '../schedules/ScheduleList'
import { runDetection } from '../trends/api'

interface JobRun {
  id: number
  job_class: string
  status: string
  attempts: number
  started_at: string | null
  finished_at: string | null
  duration_ms: number | null
  error?: string
  meta?: Record<string, unknown> | null
}

/** Worker classes read as product verbs, not PHP class names. */
const JOB_LABELS: Record<string, string> = {
  CollectSourceItemsJob: 'Fetch source',
  DetectTrendsJob: 'Find trends',
  CalculateTrendScoreJob: 'Score trend',
  GeneratePostJob: 'Generate post',
  SuggestSnippetJob: 'Suggest snippet',
  GenerateImagePromptJob: 'Generate image prompt',
  GenerateHashtagsJob: 'Generate hashtags',
  WriteScheduledPostsJob: 'Start scheduled posts',
  CleanupOldTrendsJob: 'Clean up old trends',
  RevisePostJob: 'Revise post',
  ScorePostQualityJob: 'Check quality',
  RefreshAiModelsJob: 'Refresh AI models',
}

const JOB_STATUS: Record<string, { label: string; className: string }> = {
  success: { label: 'Done', className: 'bg-success-soft text-success' },
  running: { label: 'Running', className: 'bg-info-soft text-info' },
  failed: { label: 'Failed', className: 'bg-danger-soft text-danger' },
  queued: { label: 'Queued', className: 'bg-surface-muted text-muted-foreground' },
}

const TABS = ['all', 'success', 'failed', 'running'] as const

function jobLabel(jobClass: string): string {
  const base = jobClass.replace(/^App\\Jobs\\/, '')

  return JOB_LABELS[base] ?? base
}

export function JobsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [runs, setRuns] = useState<JobRun[] | null>(null)
  const tabParam = searchParams.get('tab')
  const tab = TABS.includes(tabParam as (typeof TABS)[number])
    ? (tabParam as (typeof TABS)[number])
    : 'all'
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [logLines, setLogLines] = useState<string[] | null>(null)
  const [detecting, setDetecting] = useState(false)

  function setTab(next: (typeof TABS)[number]) {
    const params = new URLSearchParams(searchParams)
    if (next === 'all') params.delete('tab')
    else params.set('tab', next)
    setSearchParams(params, { replace: true })
  }

  const load = useCallback(() => {
    api<{ data: JobRun[] }>('/jobs')
      .then(({ data }) => setRuns(data))
      .catch(() => toast.error('Could not refresh the runs.', { id: 'jobs-load' }))
  }, [])

  useEffect(() => {
    load()

    if (!autoRefresh) return

    const timer = setInterval(() => !document.hidden && load(), 5000)
    return () => clearInterval(timer)
  }, [load, autoRefresh])

  function handleRunDetection() {
    setDetecting(true)

    runDetection()
      .then(() => {
        toast.success('Trend search queued. New runs appear below.')
        setTimeout(load, 1500)
      })
      .catch(() => toast.error('Could not queue the trend search.'))
      .finally(() => setDetecting(false))
  }

  function toggleRow(run: JobRun) {
    if (expanded === run.id) {
      setExpanded(null)
      return
    }

    setExpanded(run.id)
    setLogLines(null)

    api<{ data: { lines: string[] } }>(`/jobs/${run.id}/log`)
      .then(({ data }) => setLogLines(data.lines))
      .catch(() => {
        setLogLines([])
        toast.error('Could not read the pipeline log for this run.')
      })
  }

  const filtered = runs?.filter((run) => (tab === 'all' ? true : run.status === tab)) ?? []

  return (
    <div className="mx-auto max-w-[1280px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
      <PageHeader
        title="Automation"
        description="Posts written for you on a schedule, and the background runs behind them."
        actions={
          <>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={autoRefresh} onCheckedChange={setAutoRefresh} />
              Auto-refresh
            </label>
            <Button variant="outline" size="sm" onClick={load}>
              <ArrowsClockwiseIcon className="size-3.5" />
              Refresh
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleRunDetection}
              disabled={detecting}
              title="Groups new mentions into trends and scores them"
            >
              {detecting ? (
                <CircleNotchIcon className="size-3.5 animate-spin" />
              ) : (
                <PlayIcon className="size-3.5" />
              )}
              Find new trends
            </Button>
          </>
        }
      />

      <ScheduleList onRun={() => setTimeout(load, 1500)} />

      <h2 className="pt-3 text-base font-semibold tracking-tight">Background runs</h2>

      <Toolbar>
        <FilterGroup
          label="Show runs"
          value={tab}
          options={TABS.map((t) => ({ value: t, label: t === 'all' ? 'All' : JOB_STATUS[t].label }))}
          onChange={setTab}
        />
      </Toolbar>

      {!runs ? (
        <Skeleton className="h-64 rounded-lg" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={PulseIcon}
          title={tab === 'all' ? 'No runs yet' : `No runs marked ${JOB_STATUS[tab].label.toLowerCase()}`}
          description="Press Find new trends, or wait for the daily run at 01:00."
        />
      ) : (
        <Card className="gap-0 divide-y divide-border overflow-hidden p-0">
          <div
            aria-hidden
            className={cn(ROW_GRID, 'bg-surface-muted py-2 text-xs font-medium text-muted-foreground max-md:hidden')}
          >
            <span className="pl-7">Run</span>
            <span>Status</span>
            <span className="text-right">Took</span>
            <span className="text-right">Started</span>
            <span>Result</span>
          </div>
          {filtered.map((run) => (
            <JobRow
              key={run.id}
              run={run}
              status={
                JOB_STATUS[run.status] ?? {
                  label: run.status,
                  className: 'bg-surface-muted text-muted-foreground',
                }
              }
              expanded={expanded === run.id}
              logLines={logLines}
              onToggle={() => toggleRow(run)}
            />
          ))}
        </Card>
      )}
    </div>
  )
}

const ROW_GRID =
  'grid items-center gap-x-6 px-4 md:grid-cols-[minmax(0,1.3fr)_5rem_5rem_6rem_minmax(0,1.6fr)]'

interface JobRowProps {
  run: JobRun
  status: { label: string; className: string }
  expanded: boolean
  logLines: string[] | null
  onToggle: () => void
}

function JobRow({ run, status, expanded, logLines, onToggle }: JobRowProps) {
  const Caret = expanded ? CaretDownIcon : CaretRightIcon

  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className={cn(
          ROW_GRID,
          'w-full grid-cols-[minmax(0,1fr)_auto] gap-y-1 py-2.5 text-left text-sm transition-colors duration-150 hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
        )}
      >
        <span className="flex min-w-0 items-center gap-3 font-medium">
          <Caret className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{jobLabel(run.job_class)}</span>
          {run.attempts > 1 ? (
            <span className="shrink-0 text-xs font-normal text-muted-foreground">
              attempt {run.attempts}
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            'w-fit rounded-sm px-1.5 py-0.5 text-xs font-medium whitespace-nowrap',
            status.className,
          )}
        >
          {status.label}
        </span>
        <span className="text-right max-md:hidden">{formatDuration(run.duration_ms)}</span>
        <span className="text-right text-muted-foreground max-md:pl-7 max-md:text-left max-md:text-xs">
          {run.started_at
            ? new Date(run.started_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
            : '–'}
        </span>
        <span className="min-w-0 max-md:col-span-2 max-md:pl-7">
          {run.status === 'failed' && run.error ? (
            <span className="line-clamp-2 text-danger">{run.error}</span>
          ) : run.meta ? (
            <MetaSummary meta={run.meta} />
          ) : null}
        </span>
      </button>

      {expanded ? (
        <div className="px-4 pt-1 pb-4 pl-11">
          {run.status === 'failed' && run.error ? (
            <p className="mb-3 text-sm [overflow-wrap:anywhere] text-danger">{run.error}</p>
          ) : null}
          {logLines === null ? (
            <p className="text-sm text-muted-foreground">Reading the log…</p>
          ) : logLines.length === 0 ? (
            <p className="text-sm text-muted-foreground">Run {run.id} wrote no log lines.</p>
          ) : (
            <CodeBlock code={logLines.join('\n')} maxHeightClass="max-h-64" />
          )}
        </div>
      ) : null}
    </div>
  )
}

function formatDuration(ms: number | null): string {
  if (ms === null) return '–'
  if (ms >= 60_000) return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`

  return `${ms}ms`
}

function MetaSummary({ meta }: { meta: Record<string, unknown> }) {
  const interesting = [
    meta.schedule ? String(meta.schedule) : null,
    meta.posts_queued !== undefined ? `posts queued ${meta.posts_queued}` : null,
    meta.fetched !== undefined ? `fetched ${meta.fetched}` : null,
    meta.inserted !== undefined ? `inserted ${meta.inserted}` : null,
    meta.duplicates_skipped !== undefined ? `duplicates ${meta.duplicates_skipped}` : null,
    meta.trends_touched !== undefined ? `trends ${meta.trends_touched}` : null,
    meta.post_id !== undefined ? `post #${meta.post_id}` : null,
    meta.quality !== undefined ? `quality ${Math.round(Number(meta.quality))}` : null,
    meta.count !== undefined ? `tags ${meta.count}` : null,
    meta.routed_to ?? null,
  ].filter(Boolean)

  return <span className="text-muted-foreground">{interesting.join(', ')}</span>
}
