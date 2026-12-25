import { api } from '@/lib/api'

export interface Feed {
  name: string
  url: string
  /** Why it could not be read last time. */
  problem: string | null
}

export interface SourceRow {
  id: number
  name: string
  type: string
  is_enabled: boolean
  items_count: number
  /** Null for sources that are not a list of feeds. */
  feeds: Feed[] | null
}

export function fetchSources(): Promise<SourceRow[]> {
  return api<{ data: SourceRow[] }>('/sources').then(({ data }) => data)
}

type SourceResult = Promise<{ message: string; data: SourceRow }>

export function followFeed(url: string, name?: string): SourceResult {
  return api('/feeds', { method: 'POST', body: { url, name } })
}

export function unfollowFeed(sourceId: number, url: string): SourceResult {
  return api(`/sources/${sourceId}/feeds`, { method: 'DELETE', body: { url } })
}
