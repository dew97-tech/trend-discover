import { api } from '@/lib/api'

export interface Notice {
  id: number
  type: 'post_ready' | 'writing_failed'
  title: string
  body: string | null
  path: string | null
  read: boolean
  created_at: string | null
}

export interface NoticeSettings {
  post_ready: boolean
  writing_failed: boolean
  email_enabled: boolean
  email: string | null
  /** False while Laravel only writes mail to its log file. */
  email_ready: boolean
  telegram_enabled: boolean
  /** Name of the connected bot, or null. */
  telegram_bot: string | null
}

export const fetchNotices = () => api<{ unread: number; data: Notice[] }>('/notifications')

export const markNoticesRead = (upTo: number) =>
  api<{ unread: number }>('/notifications/read', { method: 'POST', body: { up_to: upTo } })

export const fetchNoticeSettings = () => api<NoticeSettings>('/notifications/settings')

export const saveNoticeSettings = (changes: Partial<NoticeSettings>) =>
  api<NoticeSettings>('/notifications/settings', { method: 'PATCH', body: changes })

export const connectTelegram = (token: string) =>
  api<NoticeSettings>('/notifications/telegram', { method: 'POST', body: { token } })

export const disconnectTelegram = () =>
  api<NoticeSettings>('/notifications/telegram', { method: 'DELETE' })

export const sendTestNotice = (channel: 'email' | 'telegram') =>
  api<{ message: string }>('/notifications/test', { method: 'POST', body: { channel } })
