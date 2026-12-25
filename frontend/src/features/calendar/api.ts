import { api } from '@/lib/api'
import type { ContentPost } from '../trends/api'

export interface CalendarPost {
  id: number
  title: string | null
  status: string
  format: string
  planned_for: string | null
  published_at: string | null
}

export interface CalendarData {
  planned: CalendarPost[]
  posted: CalendarPost[]
  /** Ready or in review, without a day. */
  unplanned: CalendarPost[]
}

export function fetchCalendar(from: string, to: string): Promise<CalendarData> {
  return api(`/calendar?from=${from}&to=${to}`)
}

export function planPost(id: number, day: string | null): Promise<{ message: string; data: ContentPost }> {
  return api(`/posts/${id}/plan`, { method: 'PATCH', body: { planned_for: day } })
}

/** Moves a post inside the loaded data, so the screen answers at once. */
export function withPlan(data: CalendarData, post: CalendarPost, day: string | null): CalendarData {
  const moved = { ...post, planned_for: day }
  const others = (list: CalendarPost[]) => list.filter((item) => item.id !== post.id)

  return {
    posted: data.posted,
    planned: day ? [...others(data.planned), moved] : others(data.planned),
    unplanned: day ? others(data.unplanned) : [moved, ...others(data.unplanned)],
  }
}
