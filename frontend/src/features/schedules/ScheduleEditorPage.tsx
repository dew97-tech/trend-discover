import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { Field } from '@/components/shared/Field'
import { FilterGroup } from '@/components/shared/FilterGroup'
import { ScorePill } from '@/components/shared/ScorePill'
import { TagInput } from '@/components/shared/TagInput'
import { fetchTaxonomy, type Taxonomy } from '@/features/trends/api'
import { ApiError } from '@/lib/api'
import { CONTENT_FORMATS, TONES } from '@/lib/content-formats'
import { ArrowLeftIcon, CircleNotchIcon, ImageSquareIcon, TrashIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import {
  createSchedule,
  deleteSchedule,
  deleteScheduleImage,
  fetchSchedule,
  fetchTopics,
  updateSchedule,
  uploadScheduleImage,
  type PostSchedule,
  type ScheduleImage,
  type ScheduleInput,
  type Topic,
} from './api'
import { LOCAL_ZONE, WEEKDAYS, describeTiming, repeatOf, type Repeat } from './describe'

const NEW_SCHEDULE: ScheduleInput = {
  name: '',
  is_enabled: true,
  days: [1, 2, 3, 4, 5, 6, 7],
  run_at: '08:00',
  timezone: LOCAL_ZONE,
  posts_per_run: 1,
  refresh_first: true,
  plan_posts: true,
  category_id: null,
  technology_id: null,
  format: null,
  tone: 'technical',
  angle: null,
  hashtags: [],
}

const REPEATS: Array<{ value: Repeat; label: string }> = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekly', label: 'Once a week' },
  { value: 'custom', label: 'Chosen days' },
]

const MAX_IMAGE_BYTES = 4 * 1024 * 1024

/** Sorted zones, always including the current value, which may be an alias. */
function zones(current: string): string[] {
  return [...new Set(['UTC', LOCAL_ZONE, current, ...Intl.supportedValuesOf('timeZone')])].sort()
}

function toInput(schedule: PostSchedule): ScheduleInput {
  return {
    name: schedule.name,
    is_enabled: schedule.is_enabled,
    days: schedule.days,
    run_at: schedule.run_at,
    timezone: schedule.timezone,
    posts_per_run: schedule.posts_per_run,
    refresh_first: schedule.refresh_first,
    plan_posts: schedule.plan_posts,
    category_id: schedule.category?.id ?? null,
    technology_id: schedule.technology?.id ?? null,
    format: schedule.format,
    tone: schedule.tone,
    angle: schedule.angle,
    hashtags: schedule.hashtags,
  }
}

export function ScheduleEditorPage() {
  const { id } = useParams()

  return <ScheduleEditor key={id} id={id ? Number(id) : null} />
}

function ScheduleEditor({ id }: { id: number | null }) {
  const navigate = useNavigate()
  const [form, setForm] = useState<ScheduleInput | null>(id === null ? NEW_SCHEDULE : null)
  const [repeat, setRepeat] = useState<Repeat>('daily')
  const [images, setImages] = useState<ScheduleImage[]>([])
  const [taxonomy, setTaxonomy] = useState<Taxonomy | null>(null)
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    fetchTaxonomy().then(setTaxonomy).catch(() => null)
  }, [])

  useEffect(() => {
    if (id === null) return

    fetchSchedule(id)
      .then((schedule) => {
        setForm(toInput(schedule))
        setRepeat(repeatOf(schedule.days))
        setImages(schedule.images)
      })
      .catch(() => setLoadFailed(true))
  }, [id])

  if (loadFailed) {
    return (
      <div className="mx-auto flex max-w-[1280px] flex-col items-start gap-4 px-4 py-10 sm:px-8">
        <h1 className="text-2xl font-bold tracking-tight">This schedule could not be loaded</h1>
        <p className="text-sm text-muted-foreground">It may have been deleted, or the server is unreachable.</p>
        <Button asChild size="sm">
          <Link to="/jobs">Back to Automation</Link>
        </Button>
      </div>
    )
  }

  if (!form) {
    return (
      <div aria-busy className="mx-auto max-w-[1280px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-96 max-w-[720px]" />
      </div>
    )
  }

  function change(changes: Partial<ScheduleInput>) {
    setForm((prev) => (prev ? { ...prev, ...changes } : prev))
  }

  function changeRepeat(next: Repeat) {
    if (!form) return
    setRepeat(next)
    if (next === 'daily') change({ days: [1, 2, 3, 4, 5, 6, 7] })
    if (next === 'weekdays') change({ days: [1, 2, 3, 4, 5] })
    if (next === 'weekly') change({ days: [form.days[0] ?? 1] })
  }

  function toggleDay(day: number) {
    if (!form) return
    if (repeat === 'weekly') change({ days: [day] })
    else {
      const days = form.days.includes(day) ? form.days.filter((d) => d !== day) : [...form.days, day]
      change({ days: days.sort() })
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!form) return
    setSaving(true)
    setErrors({})

    try {
      if (id === null) {
        const created = await createSchedule(form)
        toast.success('Schedule saved. You can add images now.')
        navigate(`/jobs/schedules/${created.id}`, { replace: true })
      } else {
        await updateSchedule(id, form)
        toast.success('Schedule saved.')
        navigate('/jobs')
      }
    } catch (err) {
      if (err instanceof ApiError && err.errors) setErrors(err.errors)
      toast.error(err instanceof Error ? err.message : 'Could not save the schedule.')
    } finally {
      setSaving(false)
    }
  }

  async function handleImages(files: File[]) {
    if (id === null) return
    setUploading(true)

    let added = 0
    for (const file of files) {
      if (file.size > MAX_IMAGE_BYTES) {
        toast.error(`${file.name} is larger than 4 MB.`)
        continue
      }
      try {
        setImages((await uploadScheduleImage(id, file)).images)
        added += 1
      } catch (err) {
        toast.error(`${file.name}: ${err instanceof Error ? err.message : 'upload failed.'}`)
      }
    }

    if (added > 0) toast.success(added === 1 ? 'Image added.' : `${added} images added.`)
    setUploading(false)
  }

  async function removeImage(image: ScheduleImage) {
    if (id === null) return
    try {
      setImages((await deleteScheduleImage(id, image.id)).images)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove the image.')
    }
  }

  async function handleDelete() {
    if (id === null) return
    setDeleting(true)
    try {
      await deleteSchedule(id)
      toast.success('Schedule deleted.')
      navigate('/jobs')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete the schedule.')
      setDeleting(false)
    }
  }

  const error = (field: string) => {
    const message = errors[field]?.[0]
    return message ? <span className="text-danger">{message}</span> : undefined
  }

  return (
    <form onSubmit={handleSubmit} className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-8">
      <Link
        to="/jobs"
        className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <ArrowLeftIcon className="size-4" />
        Automation
      </Link>
      <h1 className="mt-3 text-2xl font-bold tracking-tight">
        {id === null ? 'New schedule' : form.name || 'Schedule'}
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Posts are saved in Studio for you to review. Nothing is sent to LinkedIn.
      </p>

      <div className="mt-6 grid grid-cols-1 items-start gap-6 pb-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card className="gap-5 p-5">
            <h2 className="text-base font-semibold tracking-tight">When</h2>
            <Field label="Name" htmlFor="schedule-name" hint={error('name')}>
              <Input
                id="schedule-name"
                required
                maxLength={80}
                value={form.name}
                onChange={(e) => change({ name: e.target.value })}
                placeholder="Monday database tip"
              />
            </Field>

            <div className="space-y-2">
              <p className="text-sm font-medium">Repeat</p>
              <FilterGroup label="Repeat" value={repeat} options={REPEATS} onChange={changeRepeat} />
              {repeat === 'weekly' || repeat === 'custom' ? (
                <div role="group" aria-label="Days" className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((day) => {
                    const chosen = form.days.includes(day.value)

                    return (
                      <button
                        key={day.value}
                        type="button"
                        aria-pressed={chosen}
                        aria-label={day.long}
                        onClick={() => toggleDay(day.value)}
                        className={cn(
                          'h-9 w-12 rounded-md border text-sm font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                          chosen
                            ? 'border-transparent bg-primary text-primary-foreground'
                            : 'border-border-strong text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {day.short}
                      </button>
                    )
                  })}
                </div>
              ) : null}
              {error('days') ? <p className="text-xs">{error('days')}</p> : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-[9rem_minmax(0,1fr)_9rem]">
              <Field label="Time" htmlFor="schedule-time" hint={error('run_at')}>
                <Input
                  id="schedule-time"
                  type="time"
                  required
                  value={form.run_at}
                  onChange={(e) => change({ run_at: e.target.value })}
                />
              </Field>
              <Field label="Time zone" htmlFor="schedule-zone" hint={error('timezone')}>
                <select
                  id="schedule-zone"
                  value={form.timezone}
                  onChange={(e) => change({ timezone: e.target.value })}
                  className="h-9 w-full rounded-md border border-input bg-surface px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:bg-surface-sunken"
                >
                  {zones(form.timezone).map((zone) => (
                    <option key={zone} value={zone}>
                      {zone.replaceAll('_', ' ')}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Posts each time" htmlFor="schedule-count" hint={error('posts_per_run')}>
                <Input
                  id="schedule-count"
                  type="number"
                  min={1}
                  max={5}
                  required
                  value={form.posts_per_run || ''}
                  onChange={(e) => change({ posts_per_run: Number(e.target.value) })}
                />
              </Field>
            </div>

            <label className="flex items-start gap-3 text-sm">
              <Switch
                className="mt-0.5"
                checked={form.refresh_first}
                onCheckedChange={(refresh_first) => change({ refresh_first })}
              />
              <span>
                <span className="font-medium">Get the latest trends first</span>
                <span className="block text-muted-foreground">
                  Checks every source again before choosing a topic. The post takes a few minutes longer.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 text-sm">
              <Switch
                className="mt-0.5"
                checked={form.plan_posts}
                onCheckedChange={(plan_posts) => change({ plan_posts })}
              />
              <span>
                <span className="font-medium">Give each post a day in the calendar</span>
                <span className="block text-muted-foreground">
                  Uses the next free day, so several posts do not land on the same one.
                </span>
              </span>
            </label>
          </Card>

          <Card className="gap-5 p-5">
            <h2 className="text-base font-semibold tracking-tight">What to write</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Picker
                label="Category"
                value={form.category_id}
                anyLabel="Any category"
                options={taxonomy?.categories ?? []}
                onChange={(category_id) => change({ category_id })}
              />
              <Picker
                label="Technology"
                value={form.technology_id}
                anyLabel="Any technology"
                options={taxonomy?.technologies ?? []}
                onChange={(technology_id) => change({ technology_id })}
              />
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Style</p>
                <Select
                  value={form.format ?? 'auto'}
                  onValueChange={(value) => change({ format: value === 'auto' ? null : value })}
                >
                  <SelectTrigger className="w-full" aria-label="Style">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    <SelectItem value="auto">Match the topic</SelectItem>
                    {CONTENT_FORMATS.map((format) => (
                      <SelectItem key={format.value} value={format.value}>
                        {format.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Voice</p>
                <Select value={form.tone} onValueChange={(tone) => change({ tone })}>
                  <SelectTrigger className="w-full" aria-label="Voice">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TONES.map((tone) => (
                      <SelectItem key={tone.value} value={tone.value}>
                        {tone.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <Field label="Extra instructions" htmlFor="schedule-angle" hint={error('angle') ?? 'Optional. Applied to every post.'}>
              <Textarea
                id="schedule-angle"
                rows={2}
                maxLength={500}
                value={form.angle ?? ''}
                onChange={(e) => change({ angle: e.target.value || null })}
                placeholder="Write for junior developers and end with a question"
              />
            </Field>
          </Card>

          <Card className="gap-5 p-5">
            <h2 className="text-base font-semibold tracking-tight">Added to every post</h2>
            <Field
              label="Hashtags"
              hint={error('hashtags') ?? 'These come first. AI fills the rest, up to 8 in total.'}
            >
              <TagInput
                tags={form.hashtags}
                onChange={(hashtags) => change({ hashtags })}
                emptyText="None. AI chooses the hashtags."
              />
            </Field>

            <div className="space-y-2">
              <p className="text-sm font-medium">Images</p>
              <p className="text-xs text-muted-foreground">
                Each post gets one. They take turns, so no image repeats until all have been used.
              </p>
              {id === null ? (
                <p className="text-sm text-muted-foreground">Save the schedule first, then add images here.</p>
              ) : (
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                  {images.map((image) => (
                    <div key={image.id} className="relative">
                      <img
                        src={image.url}
                        alt={image.name}
                        loading="lazy"
                        className="aspect-square w-full rounded-md border border-border object-cover"
                      />
                      <button
                        type="button"
                        aria-label={`Remove ${image.name}`}
                        className="absolute top-1 right-1 rounded-md bg-surface p-1.5 text-danger shadow-overlay focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        onClick={() => void removeImage(image)}
                      >
                        <TrashIcon className="size-4" />
                      </button>
                    </div>
                  ))}
                  <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-input text-center text-xs text-muted-foreground transition-colors duration-150 focus-within:ring-2 focus-within:ring-ring hover:border-signal hover:text-signal">
                    {uploading ? (
                      <CircleNotchIcon className="size-5 animate-spin" />
                    ) : (
                      <ImageSquareIcon className="size-5" />
                    )}
                    {uploading ? 'Uploading' : 'Add images'}
                    <input
                      type="file"
                      multiple
                      accept="image/png,image/jpeg,image/gif,image/webp"
                      className="sr-only"
                      disabled={uploading}
                      onChange={(e) => {
                        const files = [...(e.target.files ?? [])]
                        e.target.value = ''
                        if (files.length > 0) void handleImages(files)
                      }}
                    />
                  </label>
                </div>
              )}
            </div>
          </Card>

          {id !== null ? (
            <Button
              type="button"
              variant="ghost"
              className="text-muted-foreground hover:text-danger"
              onClick={() => setConfirmDelete(true)}
            >
              <TrashIcon className="size-4" />
              Delete schedule
            </Button>
          ) : null}
        </div>

        <aside aria-label="Summary" className="space-y-3 rounded-lg border border-border bg-card p-5 lg:sticky lg:top-6">
          <h2 className="text-base font-semibold tracking-tight">What you will get</h2>
          <p className="text-sm">
            {form.days.length > 0 && form.run_at
              ? `${describeTiming(form.days, form.run_at, form.timezone)}, ${
                  form.posts_per_run === 1 ? '1 post' : `${form.posts_per_run} posts`
                }.`
              : 'Choose at least one day.'}
          </p>
          <TopicPreview categoryId={form.category_id} technologyId={form.technology_id} />
        </aside>
      </div>

      <div className="sticky bottom-16 z-[var(--z-sticky)] -mx-4 flex items-center gap-2 border-t border-border bg-surface px-4 py-3 sm:-mx-8 sm:px-8 lg:bottom-0">
        <Button type="submit" disabled={saving || form.days.length === 0}>
          {saving ? <CircleNotchIcon className="size-4 animate-spin" /> : null}
          Save schedule
        </Button>
        <Button asChild variant="outline">
          <Link to="/jobs">Cancel</Link>
        </Button>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this schedule?"
        description="It stops running and its images are removed. Posts it already wrote stay in your Library."
        confirmLabel="Delete schedule"
        onConfirm={() => void handleDelete()}
        loading={deleting}
      />
    </form>
  )
}

interface PickerProps {
  label: string
  value: number | null
  anyLabel: string
  options: Array<{ id: number; name: string }>
  onChange: (id: number | null) => void
}

function Picker({ label, value, anyLabel, options, onChange }: PickerProps) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{label}</p>
      <Select
        value={value === null ? 'any' : String(value)}
        onValueChange={(next) => onChange(next === 'any' ? null : Number(next))}
      >
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          <SelectItem value="any">{anyLabel}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.id} value={String(option.id)}>
              {option.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** The topics these settings would pick right now. */
function TopicPreview({ categoryId, technologyId }: { categoryId: number | null; technologyId: number | null }) {
  const [topics, setTopics] = useState<Topic[] | null>(null)

  useEffect(() => {
    let current = true
    fetchTopics(categoryId, technologyId)
      .then((data) => current && setTopics(data))
      .catch(() => current && setTopics([]))

    return () => {
      current = false
    }
  }, [categoryId, technologyId])

  if (topics === null) return <Skeleton className="h-32" />

  if (topics.length === 0) {
    return (
      <p className="border-t border-border pt-3 text-sm text-muted-foreground">
        No unused topic fits these settings today. Choose a broader category or technology.
      </p>
    )
  }

  return (
    <div className="space-y-2 border-t border-border pt-3">
      <h3 className="text-sm font-medium">Topics it would pick from today</h3>
      <ol className="space-y-2">
        {topics.map((topic) => (
          <li key={topic.id} className="flex items-start gap-2.5 text-sm">
            <ScorePill score={topic.trend_score} />
            <Link to={`/trends?trend=${topic.id}`} className="min-w-0 pt-1 leading-snug hover:underline">
              {topic.title}
            </Link>
          </li>
        ))}
      </ol>
    </div>
  )
}
