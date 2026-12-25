import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowsClockwiseIcon,
  CircleNotchIcon,
  CrosshairIcon,
  MagnifyingGlassIcon,
  TargetIcon,
} from '@/lib/icons'
import { toast } from 'sonner'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { CrowdingTag } from '@/components/shared/CrowdingTag'
import { EmptyState } from '@/components/shared/EmptyState'
import { PageHeader } from '@/components/shared/PageHeader'
import { ScorePill } from '@/components/shared/ScorePill'
import { fetchTrends, fetchTaxonomy, type Taxonomy } from './api'
import { TrendInspector } from './TrendInspector'
import type { Trend } from './types'
import { TREND_WORKFLOW_STATUS_KEYS, trendWorkflowMeta } from '@/lib/labels'
import { DESKTOP, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'

const DATE_RANGES = [
  { value: 'all', label: 'All time' },
  { value: '1', label: 'Last 24 hours' },
  { value: '3', label: 'Last 3 days' },
  { value: '7', label: 'Last 7 days' },
  { value: '14', label: 'Last 14 days' },
] as const

// Quick topic chips map to the existing technology_id filter.
const FOCUS_CHIPS = [
  { slug: 'laravel', label: 'Laravel' },
  { slug: 'mysql', label: 'MySQL' },
  { slug: 'react', label: 'React' },
  { slug: 'next-js', label: 'Next.js' },
  { slug: 'php', label: 'PHP' },
  { slug: 'typescript', label: 'TypeScript' },
]

export function TrendExplorerPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [trends, setTrends] = useState<Trend[]>([])
  const [taxonomy, setTaxonomy] = useState<Taxonomy | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch] = useState(() => searchParams.get('q') ?? '')
  const [debouncedSearch, setDebouncedSearch] = useState(() => searchParams.get('q') ?? '')
  const [categoryId, setCategoryId] = useState(() => searchParams.get('category') ?? 'all')
  const [technologyId, setTechnologyId] = useState<string | null>(() => searchParams.get('tech'))
  const [focusOnly, setFocusOnly] = useState(() => searchParams.get('focus') === '1')
  const [minScore, setMinScore] = useState(() => searchParams.get('min') ?? '0')
  const [dateRange, setDateRange] = useState(() => searchParams.get('range') ?? '14')
  const [workflowStatus, setWorkflowStatus] = useState(() => searchParams.get('status') ?? 'all')

  const [selectedId, setSelectedId] = useState<number | null>(
    () => Number(searchParams.get('trend')) || null,
  )
  const isDesktop = useMediaQuery(DESKTOP)
  const request = useRef(0)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 350)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    fetchTaxonomy().then(setTaxonomy).catch(() => null)
  }, [])

  // Keep the filtered view linkable — every filter lives in the URL.
  useEffect(() => {
    const params = new URLSearchParams()
    if (debouncedSearch) params.set('q', debouncedSearch)
    if (categoryId !== 'all') params.set('category', categoryId)
    if (technologyId) params.set('tech', technologyId)
    if (focusOnly) params.set('focus', '1')
    if (minScore !== '0') params.set('min', minScore)
    if (dateRange !== '14') params.set('range', dateRange)
    if (workflowStatus !== 'all') params.set('status', workflowStatus)
    if (selectedId) params.set('trend', String(selectedId))
    setSearchParams(params, { replace: true })
  }, [
    debouncedSearch,
    categoryId,
    technologyId,
    focusOnly,
    minScore,
    dateRange,
    workflowStatus,
    selectedId,
    setSearchParams,
  ])

  const filters = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      category_id: categoryId !== 'all' ? categoryId : undefined,
      technology_id: technologyId ?? undefined,
      focus: focusOnly ? '1' : undefined,
      workflow_status: workflowStatus !== 'all' ? workflowStatus : undefined,
      min_trend_score: minScore !== '0' ? minScore : undefined,
      from:
        dateRange !== 'all'
          ? new Date(Date.now() - Number(dateRange) * 86_400_000).toISOString()
          : undefined,
    }),
    [debouncedSearch, categoryId, technologyId, focusOnly, workflowStatus, minScore, dateRange],
  )

  const load = useCallback(() => {
    // Only the newest request may update the list.
    const id = ++request.current
    setLoading(true)
    setError(null)

    fetchTrends(filters)
      .then((res) => {
        if (id !== request.current) return
        setTrends(res.data)
        setNextCursor(res.next_cursor)
      })
      .catch((err) => {
        if (id === request.current) {
          setError(err instanceof Error ? err.message : 'Failed to load trends')
        }
      })
      .finally(() => id === request.current && setLoading(false))
  }, [filters])

  useEffect(() => {
    load()
  }, [load])

  // The undo button outlives the render it was made in.
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  }, [load])

  function loadMore() {
    if (!nextCursor) return
    const id = request.current
    setLoadingMore(true)

    fetchTrends(filters, nextCursor)
      .then((res) => {
        if (id !== request.current) return
        setTrends((prev) => [...prev, ...res.data])
        setNextCursor(res.next_cursor)
      })
      .catch(() => toast.error('Could not load more trends.'))
      .finally(() => setLoadingMore(false))
  }

  const filtered =
    search !== '' ||
    categoryId !== 'all' ||
    technologyId !== null ||
    focusOnly ||
    minScore !== '0' ||
    dateRange !== '14' ||
    workflowStatus !== 'all'

  function clearFilters() {
    setSearch('')
    setDebouncedSearch('')
    setCategoryId('all')
    setTechnologyId(null)
    setFocusOnly(false)
    setMinScore('0')
    setDateRange('14')
    setWorkflowStatus('all')
  }

  const inspector = selectedId ? (
    <TrendInspector
      trendId={selectedId}
      onClose={() => setSelectedId(null)}
      onStatusChange={(id, status) =>
        setTrends((prev) => prev.map((t) => (t.id === id ? { ...t, workflow_status: status } : t)))
      }
      onDeleted={(id) => {
        setSelectedId(null)
        setTrends((prev) => prev.filter((t) => t.id !== id))
      }}
      onRestored={(id) => {
        loadRef.current()
        setSelectedId(id)
      }}
    />
  ) : null

  return (
    <div className="mx-auto max-w-[1280px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
      <PageHeader
        title="Trends"
        description="Stories grouped across all sources, highest score first."
        actions={
          <Button variant="outline" size="sm" onClick={load}>
            <ArrowsClockwiseIcon className={cn('size-3.5', loading && 'animate-spin')} />
            Refresh
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full min-w-56 sm:w-auto sm:flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search trends…"
            aria-label="Search trends"
            spellCheck={false}
            className="pl-9"
          />
        </div>

        <Select value={categoryId} onValueChange={setCategoryId}>
          <SelectTrigger className="max-sm:flex-1 sm:w-48" aria-label="Category">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {taxonomy?.categories.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={minScore} onValueChange={setMinScore}>
          <SelectTrigger className="max-sm:flex-1 sm:w-40" aria-label="Minimum score">
            <SelectValue placeholder="Min score" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="0">Any score</SelectItem>
            <SelectItem value="55">55+</SelectItem>
            <SelectItem value="70">70+</SelectItem>
            <SelectItem value="75">75+ (high)</SelectItem>
          </SelectContent>
        </Select>

        <Select value={dateRange} onValueChange={setDateRange}>
          <SelectTrigger className="max-sm:flex-1 sm:w-40" aria-label="Date range">
            <SelectValue placeholder="Date range" />
          </SelectTrigger>
          <SelectContent>
            {DATE_RANGES.map((r) => (
              <SelectItem key={r.value} value={r.value}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={workflowStatus} onValueChange={setWorkflowStatus}>
          <SelectTrigger className="max-sm:flex-1 sm:w-36" aria-label="Workflow status">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any status</SelectItem>
            {TREND_WORKFLOW_STATUS_KEYS.map((key) => (
              <SelectItem key={key} value={key}>
                {trendWorkflowMeta(key).label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={focusOnly ? 'default' : 'outline'}
          size="sm"
          aria-pressed={focusOnly}
          onClick={() => setFocusOnly((v) => !v)}
          title="Only show trends matching your focus topics (Laravel, PHP/TS, React, Next.js, databases)"
        >
          <TargetIcon className="size-3.5" />
          Focus topics
        </Button>
        {FOCUS_CHIPS.map((chip) => {
          const tech = taxonomy?.technologies.find((t) => t.slug === chip.slug)
          if (!tech) return null
          const active = technologyId === String(tech.id)

          return (
            <Button
              key={chip.slug}
              variant={active ? 'default' : 'ghost'}
              size="sm"
              aria-pressed={active}
              onClick={() => setTechnologyId(active ? null : String(tech.id))}
            >
              {chip.label}
            </Button>
          )
        })}
        {filtered ? (
          <Button variant="link" size="sm" className="ml-auto" onClick={clearFilters}>
            Clear filters
          </Button>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger"
        >
          {error}
          <button type="button" className="font-medium underline" onClick={load}>
            Try again
          </button>
        </div>
      ) : null}

      <div
        className={cn(
          'grid grid-cols-1 items-start gap-5',
          isDesktop && inspector && 'grid-cols-[minmax(0,1fr)_minmax(0,420px)]',
        )}
      >
        <div className="min-w-0 space-y-4">
          {loading && trends.length === 0 ? (
            <Card className="gap-0 divide-y divide-border p-0" aria-busy>
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex items-center gap-4 px-4 py-3.5">
                  <Skeleton className="h-7 w-9" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                </div>
              ))}
            </Card>
          ) : trends.length === 0 && !error ? (
            <EmptyState
              icon={CrosshairIcon}
              title={filtered ? 'No trends match these filters' : 'No trends in the last 14 days'}
              description={
                filtered
                  ? 'Widen the date range or lower the minimum score, or start over.'
                  : 'Trends appear after your sources are collected and grouped.'
              }
              action={
                filtered ? (
                  <Button variant="outline" size="sm" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <Card
                aria-busy={loading}
                className={cn(
                  'gap-0 divide-y divide-border overflow-hidden p-0 transition-opacity duration-150',
                  loading && 'opacity-60',
                )}
              >
                {trends.map((trend) => {
                  const workflow = trendWorkflowMeta(trend.workflow_status)
                  const active = trend.id === selectedId

                  return (
                    <button
                      key={trend.id}
                      type="button"
                      aria-current={active || undefined}
                      onClick={() => setSelectedId(active && isDesktop ? null : trend.id)}
                      className={cn(
                        'flex w-full items-center gap-4 px-4 py-3 text-left transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
                        active ? 'bg-signal-soft' : 'hover:bg-surface-muted',
                      )}
                    >
                      <ScorePill score={trend.scores.trend} />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 text-sm leading-snug font-medium sm:line-clamp-1">
                          {trend.title}
                        </span>
                        <span className="mt-0.5 flex items-center gap-x-3 text-xs text-muted-foreground">
                          <span className="truncate">{trend.category?.name ?? 'General'}</span>
                          <span className="shrink-0">
                            {trend.item_count} mention{trend.item_count === 1 ? '' : 's'}
                          </span>
                          {trend.hack_style ? <span className="shrink-0">Practical tip</span> : null}
                        </span>
                      </span>
                      <CrowdingTag
                        saturation={trend.scores.saturation}
                        className={cn('sm:w-20', active && 'text-foreground')}
                      />
                      <span
                        className={cn(
                          'hidden w-14 shrink-0 rounded-sm py-0.5 text-center text-xs font-medium sm:block',
                          workflow.className,
                        )}
                      >
                        {workflow.label}
                      </span>
                    </button>
                  )
                })}
              </Card>

              {nextCursor ? (
                <div className="flex justify-center">
                  <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
                    {loadingMore ? <CircleNotchIcon className="size-4 animate-spin" /> : null}
                    Load more
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>

        {isDesktop && inspector ? (
          <aside
            aria-label="Trend details"
            className="sticky top-6 flex max-h-[calc(100svh-3rem)] flex-col overflow-hidden rounded-lg border border-border bg-card"
          >
            {inspector}
          </aside>
        ) : null}
      </div>

      {!isDesktop ? (
        <Dialog open={selectedId !== null} onOpenChange={(open) => !open && setSelectedId(null)}>
          <DialogContent
            showCloseButton={false}
            aria-describedby={undefined}
            className="flex h-[calc(100dvh-1.5rem)] flex-col gap-0 overflow-hidden p-0"
          >
            <DialogTitle className="sr-only">Trend details</DialogTitle>
            {inspector}
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  )
}
