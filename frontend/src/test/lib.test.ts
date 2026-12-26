import { afterEach, describe, expect, it, vi } from 'vitest'
import { withPlan, type CalendarPost } from '@/features/calendar/api'
import { announce, desktopEnabled, disableDesktop, enableDesktop } from '@/features/notifications/desktop'
import type { Notice } from '@/features/notifications/api'
import { describeTiming, localMoment, repeatOf } from '@/features/schedules/describe'
import {
  clearPendingGeneration,
  generationLanded,
  getPendingGenerations,
  trackGeneration,
  type PostGroup,
} from '@/features/trends/api'
import { api, ApiError } from '@/lib/api'
import { CONTENT_FORMATS, contentFormatDescription, contentFormatLabel } from '@/lib/content-formats'
import { addDays, fromDay, isMonth, nextMonday, shiftMonth, toDay, weeksOf } from '@/lib/days'
import { clearAllDrafts, clearDraft, readDraft, writeDraft } from '@/lib/drafts'
import { trendWorkflowMeta } from '@/lib/labels'
import { applyPalette, readPalette, savePalette, watchPalette } from '@/lib/palettes'
import { parsePostBody, postStats } from '@/lib/post-format'
import { isPosted, postStatusActions, postStatusMeta } from '@/lib/post-status'
import { safeUrl } from '@/lib/safe-url'
import { crowding, isOpenGround, scoreTier } from '@/lib/scores'
import { Refusal, serve } from './helpers'

describe('days', () => {
  it('covers a month with whole weeks from Monday', () => {
    const december = weeksOf('2026-12')
    expect([december[0][0], december.at(-1)?.[6], december.length]).toEqual(['2026-11-30', '2027-01-03', 5])
    // February 2027 fits four weeks exactly; August 2026 needs six.
    expect([weeksOf('2027-02').length, weeksOf('2026-08').length]).toEqual([4, 6])
    expect(december.every((week) => week.length === 7 && fromDay(week[0]).getDay() === 1)).toBe(true)
  })

  it('steps over months, years, leap days and clock changes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect([shiftMonth('2026-12', 1), shiftMonth('2027-01', -1)]).toEqual(['2027-01', '2026-12'])
    let day = '2026-01-01'
    for (let i = 0; i < 365; i++) day = addDays(day, 1)
    expect(day).toBe('2027-01-01')
  })

  it('finds the next Monday, never today', () => {
    expect([nextMonday('2026-12-25'), nextMonday('2026-12-28'), nextMonday('2026-12-27')]).toEqual([
      '2026-12-28',
      '2027-01-04',
      '2026-12-28',
    ])
  })

  it('checks month values from the address bar', () => {
    expect(['2026-12', '2026-13', '2026-1', 'x', null].map(isMonth)).toEqual([true, false, false, false, false])
    expect(toDay(new Date(2026, 0, 5))).toBe('2026-01-05')
  })
})

describe('api', () => {
  it('sends JSON with the CSRF token', async () => {
    const calls = serve({ 'POST /x': { ok: 1 } })
    await expect(api('/x', { method: 'POST', body: { a: 1 } })).resolves.toEqual({ ok: 1 })
    expect(calls).toEqual([{ method: 'POST', path: '/x', body: { a: 1 } }])
    expect(vi.mocked(fetch).mock.calls[0][1]?.headers).toMatchObject({ 'X-XSRF-TOKEN': 'token' })
  })

  it('retries once with a fresh token when the old one expired', async () => {
    let tries = 0
    const calls = serve({ 'POST /x': () => (++tries === 1 ? new Refusal(419) : { ok: 1 }), 'GET /sanctum/csrf-cookie': {} })
    await expect(api('/x', { method: 'POST' })).resolves.toEqual({ ok: 1 })
    expect(calls.map((call) => call.path)).toEqual(['/x', '/sanctum/csrf-cookie', '/x'])
  })

  it('keeps validation messages and explains rate limits', async () => {
    serve({ 'GET /bad': new Refusal(422, { message: 'No', errors: { url: ['Wrong'] } }), 'GET /busy': new Refusal(429, {}) })
    await expect(api('/bad')).rejects.toMatchObject({ message: 'No', errors: { url: ['Wrong'] } })
    await expect(api('/busy')).rejects.toThrow('Too many requests')
  })

  it('announces an ended session, but not a failed sign-in', async () => {
    const ended = vi.fn()
    window.addEventListener('auth:unauthorized', ended)
    serve({ 'GET /x': new Refusal(401), 'GET /auth/me': new Refusal(401) })
    await expect(api('/auth/me')).rejects.toBeInstanceOf(ApiError)
    expect(ended).not.toHaveBeenCalled()
    await expect(api('/x')).rejects.toThrow('Your session ended')
    expect(ended).toHaveBeenCalledOnce()
  })

  it('copes with an error page that is not JSON', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>', { status: 502 }))
    await expect(api('/x')).rejects.toThrow('Request failed (502)')
  })
})

describe('local storage', () => {
  it('keeps, reads and clears drafts, and ignores broken ones', () => {
    const draft = { title: 't', hook: 'h', body: 'b', hashtags: ['x'] }
    writeDraft(1, draft)
    writeDraft(2, draft)
    expect(readDraft(1)).toEqual(draft)
    clearDraft(1)
    localStorage.setItem('td_draft_3', '{broken')
    expect([readDraft(1), readDraft(3)]).toEqual([null, null])
    clearAllDrafts()
    expect(readDraft(2)).toBeNull()
  })

  it('remembers the palette, refuses unknown ones and follows other tabs', () => {
    expect(readPalette()).toBe('ground')
    savePalette('harbor')
    expect([readPalette(), document.documentElement.dataset.palette]).toEqual(['harbor', 'harbor'])

    const seen = vi.fn()
    const stop = watchPalette(seen)
    localStorage.setItem('td_palette', 'plum')
    window.dispatchEvent(new StorageEvent('storage', { key: 'other' }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'td_palette' }))
    stop()
    expect(seen.mock.calls).toEqual([['plum']])

    localStorage.setItem('td_palette', 'neon')
    expect(readPalette()).toBe('ground')
    applyPalette('ground')
  })

  it('works when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    savePalette('copper')
    trackGeneration(1)
    writeDraft(1, { title: '', hook: '', body: '', hashtags: [] })
    expect([readPalette(), document.documentElement.dataset.palette]).toEqual(['ground', 'copper'])
    applyPalette('ground')
  })

  it('tracks a post being written until it lands', () => {
    trackGeneration(5)
    trackGeneration(5)
    const [entry, ...rest] = getPendingGenerations()
    expect(rest).toEqual([])
    const group = (trend: number, at: number) =>
      [{ trend: { id: trend }, posts: [{ generated_at: new Date(at).toISOString() }] }] as unknown as PostGroup[]
    expect(generationLanded(entry, group(5, entry.queuedAt + 1000))).toBe(true)
    expect(generationLanded(entry, group(5, entry.queuedAt - 60_000))).toBe(false)
    expect(generationLanded(entry, group(6, entry.queuedAt + 1000))).toBe(false)
    clearPendingGeneration(5)
    expect(getPendingGenerations()).toEqual([])
  })
})

describe('desktop pop-ups', () => {
  const popups: Array<{ title: string; onclick?: () => void; close: () => void }> = []
  const notice = (id: number, read = false) =>
    ({ id, type: 'post_ready', title: `Notice ${id}`, body: null, path: `/studio/${id}`, read, created_at: null }) as Notice

  function browser(permission: NotificationPermission) {
    class FakeNotification {
      static permission = permission
      static requestPermission = async () => permission
      onclick?: () => void
      close = vi.fn()
      title: string
      constructor(title: string) {
        this.title = title
        popups.push(this)
      }
    }
    vi.stubGlobal('Notification', FakeNotification)
  }

  afterEach(() => {
    popups.length = 0
  })

  it('shows only what is new since last time', async () => {
    browser('granted')
    expect(await enableDesktop()).toBe(true)
    const open = vi.fn()
    vi.spyOn(window, 'focus').mockImplementation(() => undefined)

    announce([notice(1)], open)
    expect(popups).toEqual([])
    announce([notice(3), notice(2, true), notice(1)], open)
    announce([notice(3), notice(2, true), notice(1)], open)
    expect(popups.map((p) => p.title)).toEqual(['Notice 3'])

    popups[0].onclick?.()
    expect(open).toHaveBeenCalledWith('/studio/3')
    disableDesktop()
    announce([notice(4)], open)
    expect(popups).toHaveLength(1)
  })

  it('stays off when the browser refuses', async () => {
    browser('denied')
    expect([await enableDesktop(), desktopEnabled()]).toEqual([false, false])
  })
})

describe('calendar data', () => {
  const item = (id: number, planned_for: string | null) => ({ id, planned_for }) as CalendarPost
  const data = { planned: [item(1, '2026-12-10')], posted: [], unplanned: [item(2, null)] }

  it('moves a post onto, between and off days', () => {
    const on = withPlan(data, data.unplanned[0], '2026-12-11')
    expect([on.planned.map((p) => p.id), on.unplanned]).toEqual([[1, 2], []])
    const moved = withPlan(on, on.planned[0], '2026-12-12')
    expect(moved.planned.find((p) => p.id === 1)?.planned_for).toBe('2026-12-12')
    const off = withPlan(moved, moved.planned[1], null)
    expect([off.planned.length, off.unplanned.map((p) => p.planned_for)]).toEqual([1, [null]])
  })
})

describe('words and labels', () => {
  it('only allows web links', () => {
    expect(['https://a.test/x', 'javascript:alert(1)', 'data:text/html,x', 'nope', null].map(safeUrl)).toEqual([
      'https://a.test/x',
      null,
      null,
      null,
      null,
    ])
  })

  it('splits a post into text, lists and code', () => {
    const body = 'Intro\nmore\n\n- one\n2. two\n🚀 three\nAfter\n```sql\nSELECT 1;\n```\n\n```\nopen'
    expect(parsePostBody(body)).toEqual([
      { type: 'paragraph', text: 'Intro\nmore' },
      { type: 'list', items: ['one', 'two', '🚀 three'] },
      { type: 'paragraph', text: 'After' },
      { type: 'code', lang: 'sql', lines: ['SELECT 1;'] },
      { type: 'code', lang: null, lines: ['open'] },
    ])
    expect(postStats(body)).toMatchObject({ hook: 'Intro', paragraphs: 2 })
    expect(postStats('').words).toBe(0)
  })

  it('names statuses, formats and scores, including unknown ones', () => {
    expect([postStatusMeta('ready').label, postStatusMeta('odd_one').label]).toEqual(['Ready to post', 'odd one'])
    expect(postStatusActions('published').map((a) => a.status)).toEqual(['ready', 'archived'])
    expect(postStatusActions('ready').map((a) => a.status)).toEqual(['review', 'published', 'archived'])
    expect([isPosted('published'), isPosted('ready')]).toEqual([true, false])
    expect([contentFormatLabel(CONTENT_FORMATS[0].value), contentFormatLabel('odd')]).toEqual([CONTENT_FORMATS[0].label, expect.any(String)])
    expect(contentFormatDescription(CONTENT_FORMATS[0].value)).toBe(CONTENT_FORMATS[0].description)
    expect([80, 60, 10].map(scoreTier)).toEqual(['high', 'medium', 'low'])
    expect([10, 30, 60].map(crowding)).toEqual(['open', 'filling', 'crowded'])
    expect(isOpenGround({ trend: 55, saturation: 24 }) && !isOpenGround({ trend: 54, saturation: 0 })).toBe(true)
    expect([trendWorkflowMeta(null).label, trendWorkflowMeta('nope').label, trendWorkflowMeta('posted').label]).toEqual(['Draft', 'Draft', 'Posted'])
  })

  it('describes when a schedule runs', () => {
    expect([[1, 2, 3, 4, 5, 6, 7], [1, 2, 3, 4, 5], [3], [1, 3], [1, 2, 3, 4, 6]].map(repeatOf)).toEqual([
      'daily',
      'weekdays',
      'weekly',
      'custom',
      'custom',
    ])
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    expect(describeTiming([1], '08:00', zone)).toMatch(/^Every Monday at 8:00/)
    expect(describeTiming([1, 3], '08:00', 'Pacific/Chatham')).toMatch(/^Mon, Wed at 8:00.*\(Pacific\/Chatham\)$/)
    expect(describeTiming([1], '08:00', 'Not/AZone')).toContain('Not/AZone')
    expect(localMoment('2026-12-26T08:00:00')).toContain('26')
  })
})
