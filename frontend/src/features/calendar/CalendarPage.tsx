import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { LoadFailed } from '@/components/shared/LoadFailed'
import { PageHeader } from '@/components/shared/PageHeader'
import { formatDay, fromDay, isMonth, shiftMonth, toDay, weeksOf } from '@/lib/days'
import { ArrowLeftIcon, CaretRightIcon, PlusIcon } from '@/lib/icons'
import { postStatusMeta } from '@/lib/post-status'
import { DESKTOP, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { updatePostStatus } from '../trends/api'
import { fetchCalendar, planPost, withPlan, type CalendarData, type CalendarPost } from './api'
import { PlanDialog } from './PlanDialog'

const DRAG_TYPE = 'application/x-td-post'

const WEEKDAYS = Array.from({ length: 7 }, (_, i) =>
  // 5 January 2026 was a Monday.
  new Date(2026, 0, 5 + i, 12).toLocaleDateString(undefined, { weekday: 'short' }),
)

export function CalendarPage() {
  const navigate = useNavigate()
  const isDesktop = useMediaQuery(DESKTOP)
  const [searchParams, setSearchParams] = useSearchParams()
  const today = toDay(new Date())
  const asked = searchParams.get('month')
  const month = isMonth(asked) ? asked : today.slice(0, 7)
  const weeks = useMemo(() => weeksOf(month), [month])

  const [data, setData] = useState<CalendarData | null>(null)
  const [failed, setFailed] = useState(false)
  const [planning, setPlanning] = useState<CalendarPost | null>(null)
  const [filling, setFilling] = useState<string | null>(null)
  const request = useRef(0)

  const load = useCallback(() => {
    const id = ++request.current

    fetchCalendar(weeks[0][0], weeks[weeks.length - 1][6])
      .then((result) => {
        if (id !== request.current) return
        setData(result)
        setFailed(false)
      })
      .catch(() => id === request.current && setFailed(true))
  }, [weeks])

  useEffect(load, [load])

  const byDay = useMemo(() => {
    const days = new Map<string, CalendarPost[]>()
    const add = (day: string, post: CalendarPost) => days.set(day, [...(days.get(day) ?? []), post])

    data?.posted.forEach((post) => post.published_at && add(toDay(new Date(post.published_at)), post))
    data?.planned.forEach((post) => post.planned_for && add(post.planned_for, post))

    return days
  }, [data])

  function showMonth(next: string) {
    setSearchParams(next === today.slice(0, 7) ? {} : { month: next }, { replace: true })
  }

  function plan(post: CalendarPost, day: string | null, undoable = true) {
    if (!data || post.planned_for === day) return
    const before = post.planned_for

    // An answer to an older request must not undo what is on screen.
    request.current++
    setData((current) => (current ? withPlan(current, post, day) : current))
    setPlanning(null)
    setFilling(null)

    planPost(post.id, day)
      .then(() => {
        toast.success(day ? `Planned for ${formatDay(day)}.` : 'Taken off the calendar.', {
          id: `plan-${post.id}`,
          action: undoable
            ? { label: 'Undo', onClick: () => plan({ ...post, planned_for: day }, before, false) }
            : undefined,
        })
      })
      .catch((err: Error) => toast.error(err.message || 'Could not plan the post.'))
      .finally(load)
  }

  function markPosted(post: CalendarPost) {
    setPlanning(null)
    updatePostStatus(post.id, 'published')
      .then(({ message }) => toast.success(message))
      .catch((err: Error) => toast.error(err.message || 'Status change failed.'))
      .finally(load)
  }

  function dropped(event: React.DragEvent, day: string | null) {
    event.preventDefault()
    const id = Number(event.dataTransfer.getData(DRAG_TYPE))
    const post = [...(data?.planned ?? []), ...(data?.unplanned ?? [])].find((item) => item.id === id)
    if (post) plan(post, day)
  }

  const open = (post: CalendarPost) =>
    post.status === 'published' ? navigate(`/studio/${post.id}`) : setPlanning(post)
  const title = fromDay(`${month}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const shared = { today, byDay, onOpen: open, onAdd: setFilling, onDrop: dropped }

  return (
    <div className="mx-auto max-w-[1280px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
      <PageHeader
        title="Calendar"
        description="Give each post a day, then copy it into LinkedIn when the day comes. Nothing is published for you."
      />

      <div className="flex items-center gap-2">
        <h2 aria-live="polite" className="min-w-0 flex-1 text-lg font-semibold tracking-tight">
          {title}
        </h2>
        <Button variant="outline" size="icon-sm" aria-label="Previous month" onClick={() => showMonth(shiftMonth(month, -1))}>
          <ArrowLeftIcon />
        </Button>
        <Button variant="outline" size="sm" onClick={() => showMonth(today.slice(0, 7))}>
          Today
        </Button>
        <Button variant="outline" size="icon-sm" aria-label="Next month" onClick={() => showMonth(shiftMonth(month, 1))}>
          <ArrowLeftIcon className="rotate-180" />
        </Button>
      </div>

      {!data && failed ? (
        <LoadFailed onRetry={load} />
      ) : !data ? (
        <Skeleton className="h-[34rem] rounded-lg" />
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
          {isDesktop ? <MonthGrid weeks={weeks} month={month} {...shared} /> : <Agenda weeks={weeks} month={month} {...shared} />}

          <Card
            className="gap-3 p-4 lg:sticky lg:top-8"
            onDragOver={(event) => event.dataTransfer.types.includes(DRAG_TYPE) && event.preventDefault()}
            onDrop={(event) => dropped(event, null)}
          >
            <div>
              <h2 className="text-base font-semibold tracking-tight">Not planned</h2>
              {data.unplanned.length > 0 ? (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {isDesktop ? 'Drag one onto a day, or press it to choose.' : 'Press one to choose its day.'}
                </p>
              ) : null}
            </div>
            {data.unplanned.length === 0 ? (
              <p className="text-sm text-muted-foreground">Every finished post has a day.</p>
            ) : (
              <ul className="space-y-1.5 lg:max-h-[60vh] lg:overflow-y-auto">
                {data.unplanned.map((post) => (
                  <li key={post.id}>
                    <PostChip post={post} today={today} onOpen={open} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      <PlanDialog
        post={planning}
        showOpen
        onClose={() => setPlanning(null)}
        onPlan={(day) => planning && plan(planning, day)}
        onMarkPosted={() => planning && markPosted(planning)}
      />
      <FillDayDialog
        day={filling}
        posts={data?.unplanned ?? []}
        onClose={() => setFilling(null)}
        onPick={(post) => filling && plan(post, filling)}
      />
    </div>
  )
}

interface DaysProps {
  weeks: string[][]
  month: string
  today: string
  byDay: Map<string, CalendarPost[]>
  onOpen: (post: CalendarPost) => void
  onAdd: (day: string) => void
  onDrop: (event: React.DragEvent, day: string) => void
}

function MonthGrid({ weeks, month, today, byDay, onOpen, onAdd, onDrop }: DaysProps) {
  const [over, setOver] = useState<string | null>(null)

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            {WEEKDAYS.map((name) => (
              <th key={name} scope="col" className="border-b border-border px-2 py-2 text-left text-xs font-medium text-muted-foreground">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {weeks.map((week) => (
            <tr key={week[0]} className="divide-x divide-border">
              {week.map((day) => {
                const past = day < today

                return (
                  <td
                    key={day}
                    aria-current={day === today ? 'date' : undefined}
                    onDragOver={(event) => {
                      if (past || !event.dataTransfer.types.includes(DRAG_TYPE)) return
                      event.preventDefault()
                      setOver(day)
                    }}
                    onDragLeave={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(null)
                    }}
                    onDrop={(event) => {
                      setOver(null)
                      if (!past) onDrop(event, day)
                    }}
                    className={cn(
                      'group h-28 p-1.5 align-top transition-colors duration-150',
                      !day.startsWith(month) && 'bg-surface-sunken',
                      over === day && 'bg-signal-soft',
                    )}
                  >
                    <div className="mb-1 flex h-6 items-center justify-between">
                      <time
                        dateTime={day}
                        className={cn(
                          'flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs',
                          day === today
                            ? 'bg-highlight font-semibold text-highlight-foreground'
                            : 'text-muted-foreground',
                        )}
                      >
                        {fromDay(day).getDate()}
                      </time>
                      {!past ? (
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Add a post on ${formatDay(day)}`}
                          onClick={() => onAdd(day)}
                          className="text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                        >
                          <PlusIcon />
                        </Button>
                      ) : null}
                    </div>
                    <ul className="space-y-1">
                      {(byDay.get(day) ?? []).map((post) => (
                        <li key={post.id}>
                          <PostChip post={post} today={today} onOpen={onOpen} />
                        </li>
                      ))}
                    </ul>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

/** Phones get a list. Past days without a post are left out. */
function Agenda({ weeks, month, today, byDay, onOpen, onAdd }: DaysProps) {
  const days = weeks.flat().filter((day) => day.startsWith(month) && (day >= today || byDay.has(day)))

  if (days.length === 0) {
    return <p className="py-6 text-sm text-muted-foreground">Nothing was planned or posted this month.</p>
  }

  return (
    <Card className="gap-0 divide-y divide-border p-0">
      {days.map((day) => (
        <section key={day} aria-label={formatDay(day)} className="flex gap-3 px-3 py-2">
          <time
            dateTime={day}
            aria-current={day === today ? 'date' : undefined}
            className={cn(
              'flex h-9 w-28 shrink-0 items-center rounded-md px-2 text-sm whitespace-nowrap',
              day === today ? 'bg-highlight font-semibold text-highlight-foreground' : 'text-muted-foreground',
            )}
          >
            {formatDay(day)}
          </time>
          <div className="min-w-0 flex-1 space-y-1">
            {(byDay.get(day) ?? []).map((post) => (
              <PostChip key={post.id} post={post} today={today} onOpen={onOpen} />
            ))}
          </div>
          {day >= today ? (
            <Button variant="ghost" size="icon" aria-label={`Add a post on ${formatDay(day)}`} onClick={() => onAdd(day)}>
              <PlusIcon />
            </Button>
          ) : null}
        </section>
      ))}
    </Card>
  )
}

function PostChip({ post, today, onOpen }: { post: CalendarPost; today: string; onOpen: (post: CalendarPost) => void }) {
  const posted = post.status === 'published'
  const missed = !posted && post.planned_for !== null && post.planned_for < today
  const meta = postStatusMeta(post.status)

  return (
    <button
      type="button"
      draggable={!posted}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, String(post.id))
        event.dataTransfer.effectAllowed = 'move'
      }}
      onClick={() => onOpen(post)}
      title={post.title ?? undefined}
      className={cn(
        'block w-full rounded-sm px-2 py-1.5 text-left text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        !posted && 'active:cursor-grabbing',
        missed ? 'bg-warning-soft text-warning' : meta.className,
      )}
    >
      <span className="line-clamp-2 leading-snug font-medium text-foreground [overflow-wrap:anywhere]">
        {post.title ?? 'Untitled post'}
      </span>
      <span className="mt-0.5 block">{missed ? 'Not posted yet' : meta.label}</span>
    </button>
  )
}

function FillDayDialog({
  day,
  posts,
  onClose,
  onPick,
}: {
  day: string | null
  posts: CalendarPost[]
  onClose: () => void
  onPick: (post: CalendarPost) => void
}) {
  const navigate = useNavigate()
  const [shown, setShown] = useState('')

  useEffect(() => {
    if (day) setShown(formatDay(day))
  }, [day])

  return (
    <Dialog open={day !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[80dvh] flex-col sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{shown}</DialogTitle>
          <DialogDescription>
            {posts.length > 0
              ? 'Which post goes out that day?'
              : 'No finished post is waiting for a day. Write one first.'}
          </DialogDescription>
        </DialogHeader>
        {posts.length > 0 ? (
          <ul className="-mx-2 min-h-0 overflow-y-auto">
            {posts.map((post) => (
              <li key={post.id}>
                <button
                  type="button"
                  onClick={() => onPick(post)}
                  className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors duration-150 hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                >
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-sm font-medium">{post.title ?? 'Untitled post'}</span>
                    <span className="text-xs text-muted-foreground">{postStatusMeta(post.status).label}</span>
                  </span>
                  <CaretRightIcon className="size-4 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Button className="w-fit" onClick={() => navigate('/studio?new=idea')}>
            Write from your idea
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}
