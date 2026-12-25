import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { CrowdingTag } from '@/components/shared/CrowdingTag'
import { EmptyState } from '@/components/shared/EmptyState'
import { HelpTip } from '@/components/shared/HelpTip'
import { PageHeader } from '@/components/shared/PageHeader'
import { ScorePill } from '@/components/shared/ScorePill'
import { SectionHeader } from '@/components/shared/SectionHeader'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { FormatPickerDialog } from '@/features/trends/FormatPickerDialog'
import { fetchPosts, fetchTrends, updatePostStatus, type ContentPost } from '@/features/trends/api'
import type { Trend } from '@/features/trends/types'
import { api, ApiError } from '@/lib/api'
import { contentFormatLabel } from '@/lib/content-formats'
import { CheckCircleIcon, CopyIcon, CrosshairIcon, SparkleIcon, WarningIcon } from '@/lib/icons'
import { isOpenGround } from '@/lib/scores'
import { localMoment } from '@/features/schedules/describe'
import { OpenGroundMap } from './OpenGroundMap'

interface TodayPost {
  id: number
  title: string | null
  hook: string | null
  body: string
  hashtags: string[]
  format: string
  status: string
  quality_score: number | null
  trend_title?: string | null
  published_at?: string | null
}

interface DashboardData {
  new_trends: number
  high_potential: number
  generated_posts: number
  published: number
  queue_count: number
  failed_jobs_24h: number
  today_post: TodayPost | null
  next_schedule: { id: number; name: string; next_run_at: string } | null
  recent_content: Array<{
    id: number
    title: string | null
    hook: string | null
    status: string
    format: string
  }>
}

const WINDOW_DAYS = 14
const REFRESH_MS = 15_000

export function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [trends, setTrends] = useState<Trend[] | null>(null)
  const [waiting, setWaiting] = useState<ContentPost[] | null>(null)
  const [pickerTrend, setPickerTrend] = useState<Trend | null>(null)

  const load = useCallback(() => {
    const from = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString()

    Promise.all([
      api<DashboardData>('/dashboard').then(setData),
      fetchTrends({ from }, null, 50).then((res) =>
        setTrends(res.data.filter((t) => t.status !== 'archived')),
      ),
      fetchPosts({ status: 'review,ready', per_page: '5' }).then((res) => setWaiting(res.data)),
    ]).catch((err) => {
      if (err instanceof ApiError && err.status === 401) return
      toast.error('Could not refresh the overview. Showing the last data loaded.', { id: 'overview' })
    })
  }, [])

  useEffect(() => {
    load()
    const timer = setInterval(() => !document.hidden && load(), REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  // The API returns trends by score, so the first open ones are the best.
  const picks = useMemo(
    () =>
      (trends ?? [])
        .filter((t) => isOpenGround(t.scores) && t.workflow_status !== 'posted')
        .slice(0, 4),
    [trends],
  )

  async function setPostStatus(postId: number, status: string) {
    try {
      const result = await updatePostStatus(postId, status)
      toast.success(result.message)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status change failed.')
    }
  }

  async function copyPost(post: TodayPost) {
    const tags = post.hashtags.map((t) => `#${t}`).join(' ')
    const text = [post.hook?.trim(), post.body.trim(), tags].filter(Boolean).join('\n\n')

    try {
      await navigator.clipboard.writeText(text)
      toast.success(
        'Copied. Paste it into LinkedIn.',
        post.status !== 'published'
          ? {
              action: {
                label: 'Mark as posted',
                onClick: () => void setPostStatus(post.id, 'published'),
              },
            }
          : undefined,
      )
    } catch {
      toast.error('The browser blocked the clipboard. Open the post and copy it from the preview.')
    }
  }

  const today = data?.today_post ?? null

  return (
    <div className="mx-auto max-w-[1280px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
      <PageHeader
        title="Overview"
        description={
          data ? (
            <>
              Tracking{' '}
              <Link to="/trends?range=all" className="font-medium text-foreground underline decoration-border-strong hover:decoration-foreground">
                {data.new_trends} trends
              </Link>
              , {data.high_potential} scoring 75 or higher.{' '}
              <Link to="/library?tab=all" className="font-medium text-foreground underline decoration-border-strong hover:decoration-foreground">
                {data.generated_posts} posts
              </Link>{' '}
              written, {data.published} published.
            </>
          ) : (
            'Loading your workspace…'
          )
        }
      />

      {data && data.failed_jobs_24h > 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">
          <WarningIcon className="size-4 shrink-0" />
          {data.failed_jobs_24h === 1
            ? '1 background run failed in the last 24 hours.'
            : `${data.failed_jobs_24h} background runs failed in the last 24 hours.`}
          <Link to="/jobs?tab=failed" className="ml-auto font-medium underline">
            See what failed
          </Link>
        </div>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <Card className="gap-5 p-5">
          <SectionHeader
            title="Where there is still room"
            help={
              <HelpTip text="Each dot is a trend from the last 14 days. Higher means a better score. Further left means fewer sources cover it. The marked zone holds topics scoring 55 or more with crowding under 25." />
            }
            actions={
              <Link to="/trends" className="text-sm font-medium text-signal hover:underline">
                All trends
              </Link>
            }
          />

          {trends === null ? (
            <Skeleton className="h-[375px]" />
          ) : trends.length === 0 ? (
            <EmptyState
              icon={CrosshairIcon}
              title="Nothing to map yet"
              description="Collect from your sources first. New stories are grouped and scored, then plotted here."
              action={
                <Button asChild size="sm">
                  <Link to="/jobs">Go to Automation</Link>
                </Button>
              }
            />
          ) : (
            <>
              <OpenGroundMap trends={trends} ranked={picks.map((t) => t.id)} />

              {picks.length > 0 ? (
                <ol className="divide-y divide-border border-t border-border">
                  {picks.map((trend, index) => (
                    <li key={trend.id} className="flex items-center gap-3 py-3 last:pb-0">
                      <span
                        aria-hidden
                        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-map-open text-xs font-bold text-white dark:text-[#06231a]"
                      >
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <Link
                          to={`/trends?trend=${trend.id}`}
                          className="line-clamp-2 text-sm leading-snug font-medium hover:underline"
                        >
                          {trend.title}
                        </Link>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                          {trend.category?.name ?? 'Uncategorized'}
                          <CrowdingTag saturation={trend.scores.saturation} />
                          {trend.has_post ? <span>Post exists</span> : null}
                        </p>
                      </div>
                      <ScorePill score={trend.scores.trend} className="max-sm:hidden" />
                      <Button size="sm" variant="outline" onClick={() => setPickerTrend(trend)}>
                        <SparkleIcon className="size-4" />
                        Write
                      </Button>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="border-t border-border pt-4 text-sm text-muted-foreground">
                  No trend is on open ground right now. The highest scoring ones are in{' '}
                  <Link to="/trends" className="font-medium text-signal underline">
                    Trends
                  </Link>
                  .
                </p>
              )}
            </>
          )}
        </Card>

        <div className="space-y-6">
          <Card className="gap-4 p-5">
            <SectionHeader
              title="Today's post"
              help={<HelpTip text="The newest post from the last 24 hours. Set when posts are written in Automation." />}
              actions={today ? <StatusBadge status={today.status} /> : null}
            />
            {!data ? (
              <Skeleton className="h-44" />
            ) : today ? (
              <>
                <div className="space-y-2">
                  <Link
                    to={`/studio/${today.id}`}
                    className="block text-lg leading-snug font-semibold tracking-tight hover:underline"
                  >
                    {today.hook || today.title}
                  </Link>
                  <p className="line-clamp-4 text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
                    {today.body}
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  {contentFormatLabel(today.format)}, quality {Math.round(today.quality_score ?? 0)} out
                  of 100
                  {today.published_at
                    ? `, posted ${new Date(today.published_at).toLocaleDateString()}`
                    : ''}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => void copyPost(today)}>
                    <CopyIcon className="size-4" />
                    Copy for LinkedIn
                  </Button>
                  {today.status !== 'published' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void setPostStatus(today.id, 'published')}
                    >
                      <CheckCircleIcon className="size-4" />
                      Mark as posted
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void setPostStatus(today.id, 'ready')}
                    >
                      Unmark as posted
                    </Button>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                No post was written in the last 24 hours.{' '}
                {data.next_schedule ? (
                  <>
                    <Link
                      to={`/jobs/schedules/${data.next_schedule.id}`}
                      className="font-medium text-signal underline"
                    >
                      {data.next_schedule.name}
                    </Link>{' '}
                    writes the next one {localMoment(data.next_schedule.next_run_at)}.
                  </>
                ) : (
                  <>
                    Turn on a schedule in{' '}
                    <Link to="/jobs" className="font-medium text-signal underline">
                      Automation
                    </Link>{' '}
                    to have posts written for you.
                  </>
                )}
              </p>
            )}
          </Card>

          <Card className="gap-3 p-5">
            <SectionHeader
              title={data && data.queue_count > 0 ? `Waiting on you (${data.queue_count})` : 'Waiting on you'}
              actions={
                <Link to="/library" className="text-sm font-medium text-signal hover:underline">
                  Library
                </Link>
              }
            />
            {waiting === null ? (
              <Skeleton className="h-24" />
            ) : waiting.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nothing to review. Posts land here once they pass the quality check.
              </p>
            ) : (
              <PostList posts={waiting} />
            )}
          </Card>

          {data && data.recent_content.length > 0 ? (
            <Card className="gap-3 p-5">
              <SectionHeader title="Recently edited" />
              <PostList posts={data.recent_content} />
            </Card>
          ) : null}
        </div>
      </div>

      <FormatPickerDialog
        trendId={pickerTrend?.id ?? 0}
        open={pickerTrend !== null}
        onOpenChange={(open) => !open && setPickerTrend(null)}
        onQueued={() => setTimeout(load, 4000)}
      />
    </div>
  )
}

function PostList({
  posts,
}: {
  posts: Array<{ id: number; title: string | null; hook: string | null; status: string; format: string }>
}) {
  return (
    <CardContent className="-mx-2 p-0">
      {posts.map((post) => (
        <Link
          key={post.id}
          to={`/studio/${post.id}`}
          className="flex items-center gap-3 rounded-md px-2 py-2 transition-colors duration-150 hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">
              {post.hook || post.title || 'Untitled post'}
            </span>
            <span className="block text-xs text-muted-foreground">{contentFormatLabel(post.format)}</span>
          </span>
          <StatusBadge status={post.status} />
        </Link>
      ))}
    </CardContent>
  )
}
