import { api } from '@/lib/api'

export interface ScheduleImage {
  id: number
  name: string
  url: string
  last_used_at: string | null
}

export interface PostSchedule {
  id: number
  name: string
  is_enabled: boolean
  /** ISO weekdays: 1 is Monday, 7 is Sunday. */
  days: number[]
  /** Local time in `timezone`, as HH:MM. */
  run_at: string
  timezone: string
  posts_per_run: number
  refresh_first: boolean
  plan_posts: boolean
  category: { id: number; name: string } | null
  technology: { id: number; name: string } | null
  format: string | null
  tone: string
  angle: string | null
  hashtags: string[]
  next_run_at: string | null
  last_run_at: string | null
  last_error: string | null
  images: ScheduleImage[]
  recent_posts: Array<{ id: number; title: string | null; status: string; generated_at: string | null }>
}

export interface ScheduleInput {
  name: string
  is_enabled: boolean
  days: number[]
  run_at: string
  timezone: string
  posts_per_run: number
  refresh_first: boolean
  plan_posts: boolean
  category_id: number | null
  technology_id: number | null
  format: string | null
  tone: string
  angle: string | null
  hashtags: string[]
}

export interface Topic {
  id: number
  title: string
  trend_score: number
}

type One = { data: PostSchedule }

export const fetchSchedules = () =>
  api<{ data: PostSchedule[] }>('/schedules').then(({ data }) => data)

export const fetchSchedule = (id: number) => api<One>(`/schedules/${id}`).then(({ data }) => data)

export const createSchedule = (input: ScheduleInput) =>
  api<One>('/schedules', { method: 'POST', body: input }).then(({ data }) => data)

export const updateSchedule = (id: number, changes: Partial<ScheduleInput>) =>
  api<One>(`/schedules/${id}`, { method: 'PATCH', body: changes }).then(({ data }) => data)

export const deleteSchedule = (id: number) =>
  api<{ message: string }>(`/schedules/${id}`, { method: 'DELETE' })

export const runSchedule = (id: number) =>
  api<{ message: string }>(`/schedules/${id}/run`, { method: 'POST' })

export function uploadScheduleImage(id: number, file: File): Promise<PostSchedule> {
  const form = new FormData()
  form.append('image', file)

  return api<One>(`/schedules/${id}/images`, { method: 'POST', body: form }).then(({ data }) => data)
}

export const deleteScheduleImage = (id: number, imageId: number) =>
  api<One>(`/schedules/${id}/images/${imageId}`, { method: 'DELETE' }).then(({ data }) => data)

export function fetchTopics(categoryId: number | null, technologyId: number | null): Promise<Topic[]> {
  const params = new URLSearchParams()
  if (categoryId) params.set('category_id', String(categoryId))
  if (technologyId) params.set('technology_id', String(technologyId))

  return api<{ data: Topic[] }>(`/schedules/topics?${params}`).then(({ data }) => data)
}
