import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { EmptyState } from '@/components/shared/EmptyState'
import { LoadFailed } from '@/components/shared/LoadFailed'
import { SectionHeader } from '@/components/shared/SectionHeader'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { NotePencilIcon, PlayIcon, PlusIcon, WarningIcon } from '@/lib/icons'
import { fetchSchedules, runSchedule, updateSchedule, type PostSchedule } from './api'
import { describeTiming, localMoment } from './describe'

/** Every automatic post schedule: whether it is on, when it runs, what it wrote. */
export function ScheduleList({ onRun }: { onRun: () => void }) {
  const [schedules, setSchedules] = useState<PostSchedule[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)

  const load = useCallback(() => {
    fetchSchedules()
      .then((data) => {
        setSchedules(data)
        setFailed(false)
      })
      .catch(() => setFailed(true))
  }, [])

  useEffect(() => {
    load()
    const timer = setInterval(() => !document.hidden && load(), 10_000)
    return () => clearInterval(timer)
  }, [load])

  async function toggle(schedule: PostSchedule) {
    setBusy(schedule.id)
    try {
      const saved = await updateSchedule(schedule.id, { is_enabled: !schedule.is_enabled })
      setSchedules((prev) => prev?.map((s) => (s.id === saved.id ? saved : s)) ?? null)
      toast.success(
        saved.next_run_at ? `On. Next run ${localMoment(saved.next_run_at)}.` : `${saved.name} is off.`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not change the schedule.')
    } finally {
      setBusy(null)
    }
  }

  async function run(schedule: PostSchedule) {
    setBusy(schedule.id)
    try {
      const { message } = await runSchedule(schedule.id)
      toast.success(message)
      load()
      onRun()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start the schedule.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="space-y-3">
      <SectionHeader
        title="Automatic posts"
        actions={
          <Button asChild size="sm">
            <Link to="/jobs/schedules/new">
              <PlusIcon className="size-4" />
              New schedule
            </Link>
          </Button>
        }
      />

      {schedules === null && failed ? (
        <LoadFailed onRetry={load} />
      ) : schedules === null ? (
        <Skeleton className="h-28" />
      ) : schedules.length === 0 ? (
        <EmptyState
          icon={NotePencilIcon}
          title="No automatic posts"
          description="A schedule picks fresh topics and writes posts for you on the days you choose."
        />
      ) : (
        <Card className="gap-0 divide-y divide-border p-0">
          {schedules.map((schedule) => (
            <article
              key={schedule.id}
              aria-label={schedule.name}
              className="flex flex-wrap items-start gap-x-4 gap-y-3 px-4 py-4"
            >
              <Switch
                className="mt-0.5"
                checked={schedule.is_enabled}
                disabled={busy === schedule.id}
                aria-label={`Run ${schedule.name} automatically`}
                onCheckedChange={() => void toggle(schedule)}
              />

              <div className="min-w-0 flex-1 basis-64 space-y-1">
                <h3 className="text-sm font-semibold">
                  <Link to={`/jobs/schedules/${schedule.id}`} className="hover:underline">
                    {schedule.name}
                  </Link>
                </h3>
                <p className="text-sm text-muted-foreground">
                  {describeTiming(schedule.days, schedule.run_at, schedule.timezone)},{' '}
                  {schedule.posts_per_run === 1 ? '1 post' : `${schedule.posts_per_run} posts`}
                  {schedule.technology || schedule.category
                    ? ` about ${(schedule.technology ?? schedule.category)?.name}`
                    : ''}
                  .{' '}
                  {schedule.next_run_at ? `Next ${localMoment(schedule.next_run_at)}.` : 'Turned off.'}
                </p>
                {schedule.last_error ? (
                  <p className="flex items-start gap-1.5 text-sm text-warning">
                    <WarningIcon className="mt-0.5 size-4 shrink-0" />
                    <span className="[overflow-wrap:anywhere]">Last run: {schedule.last_error}</span>
                  </p>
                ) : null}
                {schedule.recent_posts.length > 0 ? (
                  <ul className="space-y-1 pt-1">
                    {schedule.recent_posts.map((post) => (
                      <li key={post.id} className="flex items-center gap-2">
                        <Link to={`/studio/${post.id}`} className="min-w-0 truncate text-sm hover:underline">
                          {post.title || 'Untitled post'}
                        </Link>
                        <StatusBadge status={post.status} />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <div className="flex gap-2 max-sm:pl-13">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === schedule.id}
                  onClick={() => void run(schedule)}
                >
                  <PlayIcon className="size-4" />
                  Run now
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link to={`/jobs/schedules/${schedule.id}`}>Edit</Link>
                </Button>
              </div>
            </article>
          ))}
        </Card>
      )}
    </section>
  )
}
