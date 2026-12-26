import { api } from '@/lib/api'
import type { Trend } from './types'

/** Laravel resource collections put the cursor under `meta`. */
interface CursorPage<T> {
  data: T[]
  meta: { next_cursor: string | null }
}

function flattenPage<T>({ data, meta }: CursorPage<T>): { data: T[]; next_cursor: string | null } {
  return { data, next_cursor: meta.next_cursor }
}

export interface TrendFilters {
  search?: string
  category_id?: string
  technology_id?: string
  status?: string
  workflow_status?: string
  min_trend_score?: string
  focus?: string
  from?: string
}

export interface PaginatedTrends {
  data: Trend[]
  next_cursor: string | null
}

export function fetchTrends(
  filters: TrendFilters,
  cursor?: string | null,
  perPage = 12,
): Promise<PaginatedTrends> {
  const params = new URLSearchParams()

  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value)
  })

  params.set('per_page', String(perPage))

  if (cursor) params.set('cursor', cursor)

  return api<CursorPage<Trend>>(`/trends?${params.toString()}`).then(flattenPage)
}

export interface TrendDetail extends Trend {
  why_matters: string | null
  score_breakdown: Record<string, number> | null
  applied_weights: Record<string, number> | null
  sources: Array<{
    source: string | null
    title: string | null
    url: string | null
    metrics: Record<string, number>
    published_at: string | null
  }>
}

export function fetchTrend(id: number): Promise<TrendDetail> {
  // Detail responses arrive as {data:{…}, score_breakdown, sources, …} —
  // flatten once so consumers read scores/sources off one level.
  return api<TrendDetail & { data: Trend }>(`/trends/${id}`).then(
    (res) => ({ ...res, ...res.data }),
  )
}

export function rescoreTrend(id: number): Promise<{ message: string }> {
  return api(`/trends/${id}/rescore`, { method: 'POST' })
}

/** Manual workflow state: draft | ready | posted. */
export function updateTrendWorkflowStatus(
  id: number,
  status: 'draft' | 'ready' | 'posted',
): Promise<{ message: string; data: Trend }> {
  return api(`/trends/${id}/workflow-status`, { method: 'PATCH', body: { status } })
}

export function deleteTrend(id: number): Promise<{ message: string }> {
  return api(`/trends/${id}`, { method: 'DELETE' })
}

/** Undoes deleteTrend. */
export function restoreTrend(id: number): Promise<{ message: string }> {
  return api(`/trends/${id}/restore`, { method: 'POST' })
}

export function runDetection(): Promise<{ message: string }> {
  return api('/pipeline/detect', { method: 'POST' })
}

export interface Taxonomy {
  categories: Array<{ id: number; name: string; slug: string }>
  technologies: Array<{ id: number; name: string; slug: string; category_id: number | null }>
  focus: Focus
}

/** Topics that rank higher. */
export interface Focus {
  technology_slugs: string[]
  category_slugs: string[]
}

export function fetchTaxonomy(): Promise<Taxonomy> {
  return api<Taxonomy>('/taxonomy')
}

// ── Post generation ────────────────────────────────────────────────

export interface GenerateSpec {
  format: string
  tone?: string
  angle?: string
}

export interface ContentPost {
  id: number
  trend_id: number
  trend?: { id: number; title: string; origin?: Trend['origin']; source_url?: string | null } | null
  title: string | null
  hook: string | null
  body: string
  format: string
  tone: string
  angle?: string | null
  hashtags?: string[] | null
  status: string
  quality_score: number | null
  quality_breakdown: {
    dimensions?: Record<string, number>
    issues?: string[]
  } | null
  word_count: number | null
  version_count?: number
  generated_at: string | null
  published_at?: string | null
  published_channel?: string | null
  updated_at?: string | null
  /** The day it should go out, as YYYY-MM-DD. */
  planned_for?: string | null
}

export interface PostGroup {
  trend: {
    id: number
    title: string
    origin?: Trend['origin']
    category: { id: number; name: string; slug: string } | null
    trend_score: number
    focus_score: number
    hack_style: boolean
    deleted: boolean
  }
  post_count: number
  latest_at: string | null
  posts: ContentPost[]
}

export interface GroupedPostsFilters {
  status?: string
  format?: string
  search?: string
}

/** Posts grouped under their trend — powers the Studio working view. */
export function fetchGroupedPosts(
  filters: GroupedPostsFilters = {},
  cursor?: string | null,
): Promise<{ data: PostGroup[]; next_cursor: string | null }> {
  const params = new URLSearchParams()

  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value)
  })

  params.set('per_page', '10')

  if (cursor) params.set('cursor', cursor)

  return api(`/posts/grouped?${params.toString()}`)
}

export function deletePost(id: number): Promise<{ message: string }> {
  return api(`/posts/${id}`, { method: 'DELETE' })
}

export function deleteTrendPosts(trendId: number): Promise<{ message: string; deleted: number }> {
  return api(`/posts?trend_id=${trendId}`, { method: 'DELETE' })
}

export function generatePost(trendId: number, spec: GenerateSpec): Promise<{ message: string }> {
  return api<{ message: string }>(`/trends/${trendId}/generate`, { method: 'POST', body: spec }).then((res) => {
    trackGeneration(trendId)

    return res
  })
}

/** Studio keeps checking until the post lands. Real AI runs take a few minutes. */
export function trackGeneration(trendId: number): void {
  try {
    const rest = getPendingGenerations().filter((e) => e.trendId !== trendId)
    localStorage.setItem(
      'td_pending_generations',
      JSON.stringify([...rest, { trendId, queuedAt: Date.now() }]),
    )
  } catch {
    // Storage full or blocked: Refresh in Studio still works.
  }
}

// ── Several posts at once ─────────────────────────────────────────

export interface UndoPost {
  id: number
  status: string
  published_at: string | null
}

interface BulkResult {
  changed: number
  message: string
  undo: UndoPost[]
}

export function changeStatusOfPosts(ids: number[], status: string): Promise<BulkResult> {
  return api('/posts/bulk', { method: 'POST', body: { ids, action: 'status', status } })
}

export function deletePosts(ids: number[]): Promise<BulkResult> {
  return api('/posts/bulk', { method: 'POST', body: { ids, action: 'delete' } })
}

export function undoStatusChange(posts: UndoPost[]): Promise<{ message: string }> {
  return api('/posts/bulk/undo', { method: 'POST', body: { posts } })
}

export interface PendingGeneration {
  trendId: number
  queuedAt: number
}

export function getPendingGenerations(): PendingGeneration[] {
  try {
    return (
      JSON.parse(localStorage.getItem('td_pending_generations') ?? '[]') as Array<{
        trendId: number
        queuedAt: number
      }>
    ).filter((e) => typeof e.trendId === 'number' && Date.now() - e.queuedAt < 10 * 60 * 1000)
  } catch {
    return []
  }
}

/** True once the trend has a post written after its generation was queued. */
export function generationLanded(entry: PendingGeneration, groups: PostGroup[]): boolean {
  // Timestamps from the API have whole seconds; allow a little clock drift.
  const since = entry.queuedAt - 5_000

  return groups.some(
    (group) =>
      group.trend.id === entry.trendId &&
      group.posts.some((post) => post.generated_at && new Date(post.generated_at).getTime() >= since),
  )
}

export function clearPendingGeneration(trendId: number): void {
  localStorage.setItem(
    'td_pending_generations',
    JSON.stringify(getPendingGenerations().filter((e) => e.trendId !== trendId)),
  )
}

export interface ContentPostFilters {
  status?: string
  format?: string
  trend_id?: string
  search?: string
  per_page?: string
  cursor?: string
}

export interface PaginatedPosts {
  data: ContentPost[]
  next_cursor: string | null
}

export function fetchPosts(filters: ContentPostFilters = {}): Promise<PaginatedPosts> {
  const params = new URLSearchParams()
  const { per_page, cursor, ...rest } = filters

  Object.entries(rest).forEach(([key, value]) => {
    if (value) params.set(`filter[${key}]`, value)
  })

  params.set('per_page', per_page ?? '12')

  if (cursor) params.set('cursor', cursor)

  return api<CursorPage<ContentPost>>(`/posts?${params.toString()}`).then(flattenPage)
}

export function fetchPost(id: number): Promise<{ data: ContentPost }> {
  return api(`/posts/${id}`)
}

export function patchPost(
  id: number,
  changes: { title?: string; hook?: string; body: string; hashtags?: string[] },
): Promise<{ data: ContentPost }> {
  return api(`/posts/${id}`, { method: 'PATCH', body: changes })
}

export function regeneratePost(id: number): Promise<{ message: string }> {
  return api(`/posts/${id}/regenerate`, { method: 'POST' })
}

/**
 * Lifecycle status change. `published` marks the post as posted: it stamps the
 * publish date and marks the source trend as posted too. Moving away from
 * `published` clears the stamp and restores the trend when nothing is posted.
 */
export function updatePostStatus(
  id: number,
  status: string,
): Promise<{ message: string; data: ContentPost }> {
  return api(`/posts/${id}/status`, { method: 'POST', body: { status } })
}

/** Queues AI hashtag selection for a post (async — poll the post afterwards). */
export function generatePostHashtags(id: number): Promise<{ message: string }> {
  return api(`/posts/${id}/hashtags`, { method: 'POST' })
}

// ── AI revision suggestions (hook/body corrections) ───────────────

export type RevisionTarget = 'hook' | 'body'

export type RevisionStatus = 'pending' | 'ready' | 'failed' | 'applied' | 'discarded'

export interface PostRevision {
  id: number
  content_post_id: number
  target: RevisionTarget
  instruction: string
  reference: string | null
  hook_before: string | null
  body_before: string
  hook_after: string | null
  body_after: string | null
  notes: string | null
  status: RevisionStatus
  error: string | null
  char_delta: number | null
  created_at: string | null
  updated_at: string | null
}

export function fetchRevisions(postId: number): Promise<{ data: PostRevision[] }> {
  return api(`/posts/${postId}/revisions`)
}

export function createRevision(
  postId: number,
  payload: { target: RevisionTarget; instruction: string; reference?: string },
): Promise<{ message: string; data: PostRevision }> {
  return api(`/posts/${postId}/revisions`, { method: 'POST', body: payload })
}

export function applyRevision(
  postId: number,
  revisionId: number,
): Promise<{ message: string; data: ContentPost }> {
  return api(`/posts/${postId}/revisions/${revisionId}/apply`, { method: 'POST' })
}

export function discardRevision(postId: number, revisionId: number): Promise<{ message: string }> {
  return api(`/posts/${postId}/revisions/${revisionId}/discard`, { method: 'POST' })
}

// ── Saved versions ────────────────────────────────────────────────

export interface PostVersion {
  id: number
  version: number
  title: string | null
  hook: string | null
  body: string
  created_by: 'ai' | 'user'
  restored_from: number | null
  created_at: string | null
}

export function fetchVersions(postId: number): Promise<PostVersion[]> {
  return api<{ data: PostVersion[] }>(`/posts/${postId}/versions`).then(({ data }) => data)
}

export function restoreVersion(
  postId: number,
  versionId: number,
): Promise<{ message: string; data: ContentPost }> {
  return api(`/posts/${postId}/versions/${versionId}/restore`, { method: 'POST' })
}
