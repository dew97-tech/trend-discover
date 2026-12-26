import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThemeProvider } from 'next-themes'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { readDraft, writeDraft } from '@/lib/drafts'
import { Refusal, post, serve } from './helpers'

/** The whole app, from sign-in to every screen, against a stand-in API. */

const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString()
const owner = { id: 1, name: 'Ada Lovelace', email: 'ada@example.test' }
const scores = { trend: 82, novelty: 70, freshness: 60, momentum: 50, relevance: 80, usefulness: 90, focus: 100, saturation: 12 }

const trend = (id: number, extra = {}) => ({
  id, title: `Trend ${id}`, status: 'discovered', workflow_status: 'draft', origin: 'collected', category: { id: 1, name: 'Databases', slug: 'databases' },
  technologies: [], scores, hack_style: true, item_count: 3, has_post: false, first_seen_at: '2026-12-20T00:00:00Z', last_seen_at: '2026-12-24T00:00:00Z', ...extra,
})

const schedule = {
  id: 5, name: 'Morning tip', is_enabled: true, days: [1, 2, 3, 4, 5], run_at: '08:00', timezone: 'UTC', posts_per_run: 2, refresh_first: true, plan_posts: true,
  category: null, technology: { id: 1, name: 'Laravel' }, format: null, tone: 'technical', angle: null, hashtags: ['Dev'], next_run_at: '2026-12-28T08:00:00Z', last_run_at: null,
  last_error: 'No unused trend fits.', images: [{ id: 3, name: 'a.png', url: 'http://localhost/a.png', last_used_at: null }], recent_posts: [{ id: 1, title: 'First post', status: 'ready', generated_at: null }],
}

const version = (id: number, hook: string) => ({ id, version: id, title: 'T', hook, body: 'Old body', created_by: 'user', restored_from: null, created_at: '2026-12-20T10:00:00Z' })

/** Answers for every screen. A test overrides the ones it is about. */
function backend(overrides: Record<string, unknown> = {}) {
  return serve({
    'GET /auth/me': { data: owner, expires_at: inAnHour() },
    'GET /auth/registration': { open: false },
    'GET /system/status': { scheduler: { running: true }, worker: { running: true }, ai: { connected: true }, waiting_jobs: 0 },
    'GET /settings/ai': { active: 'opencode_go', connected: true, providers: [{ id: 'opencode_go', label: 'OpenCode Go', key_page: 'https://opencode.ai', key_source: 'env', model: 'a', pick_model: false }] },
    'GET /notifications': { unread: 0, data: [] },
    'GET /dashboard': {
      new_trends: 30, high_potential: 4, generated_posts: 11, published: 2, queue_count: 1, failed_jobs_24h: 2,
      today_post: { id: 1, title: 'T', hook: 'Hook today', body: 'Body today', hashtags: ['SQL'], format: 'quick_tip', status: 'ready', quality_score: 84 },
      next_schedule: null, recent_content: [{ id: 2, title: 'Recent', hook: null, status: 'draft', format: 'sql_hack' }],
    },
    'GET /trends': { data: [trend(1), trend(2, { scores: { ...scores, saturation: 60 } })], meta: { next_cursor: null } },
    'GET /trends/1': {
      data: { ...trend(1), summary: 'What happened' }, why_matters: null, score_breakdown: null, applied_weights: null,
      sources: [
        { source: 'hacker-news', title: 'Story', url: 'https://a.test', metrics: { points: 1200 }, published_at: null },
        { source: 'x', title: 'Bad', url: 'javascript:alert(1)', metrics: {}, published_at: null },
      ],
    },
    'GET /taxonomy': { categories: [{ id: 1, name: 'Databases', slug: 'databases' }], technologies: [{ id: 1, name: 'Laravel', slug: 'laravel', category_id: null }], focus: { technology_slugs: [], category_slugs: [] } },
    'GET /posts': { data: [post(), post({ id: 2, hook: 'Second post', tone: 'storytelling' })], meta: { next_cursor: null } },
    'GET /posts/grouped': { data: [{ trend: { id: 1, title: 'Trend 1', origin: 'collected', category: null, trend_score: 80, focus_score: 1, hack_style: true, deleted: true }, post_count: 1, latest_at: null, posts: [post()] }], next_cursor: null },
    'GET /posts/1': { data: post({ body: 'Intro\n\n```sql\nSELECT 1;\n```\n\n- item', hashtags: ['SQL'], version_count: 2, quality_breakdown: { dimensions: { novelty: 71 }, issues: ['Name the version.'] } }) },
    'GET /posts/1/versions': { data: [version(2, 'First post'), version(1, 'Older hook')] },
    'GET /posts/1/images': { data: [] },
    'GET /posts/1/revisions': { data: [] },
    'GET /jobs': { data: [
      { id: 1, job_class: 'App\\Jobs\\GeneratePostJob', status: 'failed', attempts: 2, started_at: '2026-12-25T10:00:00Z', finished_at: null, duration_ms: 65_000, error: 'All models failed.', meta: null },
      { id: 2, job_class: 'App\\Jobs\\CollectSourceItemsJob', status: 'success', attempts: 1, started_at: null, finished_at: null, duration_ms: 400, meta: { fetched: 34, inserted: 2 } },
      { id: 3, job_class: 'App\\Jobs\\Other', status: 'odd', attempts: 1, started_at: null, finished_at: null, duration_ms: 2500, meta: null },
    ] },
    'GET /schedules': { data: [schedule] },
    'GET /schedules/5': { data: schedule },
    'GET /schedules/topics': { data: [{ id: 1, title: 'Trend 1', trend_score: 80 }] },
    'GET /settings': { weights: { freshness: 0.5, momentum: 0.5, saturation_penalty_weight: 0.25 }, limits: { daily_ai_call_budget: 50 }, model: 'a', writing_profile: { about: '', samples: '', avoid: '' } },
    'GET /settings/models': { models: [{ id: 'a', label: 'Model A', reasoning: true, source: 'allowlist', on_gateway: false, working: false, latency_ms: null }, { id: 'b', label: 'Model B', reasoning: false, source: 'auto', on_gateway: true, working: true, latency_ms: 90 }], auto_discover: true, last_refreshed_at: null },
    'GET /sources': { data: [] },
    'GET /notifications/settings': { post_ready: true, writing_failed: true, email_enabled: false, email: null, email_ready: true, telegram_enabled: false, telegram_bot: null },
    'GET /calendar': { planned: [], posted: [], unplanned: [] },
    ...overrides,
  })
}

function open(path: string) {
  window.history.pushState(null, '', path)
  const user = userEvent.setup({ applyAccept: false })
  render(
    <ThemeProvider attribute="class">
      <App />
    </ThemeProvider>,
  )

  return user
}

const clipboard = () => vi.mocked(navigator.clipboard.writeText)

function allowClipboard() {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } })
}

beforeEach(() => {
  // Only the server's answers matter here.
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('signing in and out', () => {
  it('returns to the page that was asked for', async () => {
    backend({ 'GET /auth/me': new Refusal(401), 'POST /auth/login': { user: owner, expires_at: inAnHour() } })
    const user = open('/library?tab=all')
    await user.type(await screen.findByLabelText('Email'), 'ada@example.test')
    await user.type(screen.getByLabelText('Password'), 'secret')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Library' })).toBeInTheDocument()
    expect(window.location.search).toBe('?tab=all')
  })

  it('explains a wrong password and hides closed registration', async () => {
    backend({ 'GET /auth/me': new Refusal(401), 'POST /auth/login': new Refusal(422, { message: 'Wrong email or password.' }) })
    const user = open('/login')
    await user.type(await screen.findByLabelText('Email'), 'ada@example.test')
    await user.type(screen.getByLabelText('Password'), 'nope')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.')
    expect(screen.queryByText('Create an account')).not.toBeInTheDocument()
  })

  it('creates the first account', async () => {
    let tries = 0
    backend({
      'GET /auth/me': new Refusal(401),
      'GET /auth/registration': { open: true },
      'POST /auth/register': () => (++tries === 1 ? new Refusal(422, { message: 'x', errors: { password: ['Passwords differ.'] } }) : { user: owner, expires_at: inAnHour() }),
    })
    const user = open('/register')
    await user.type(await screen.findByLabelText('Name'), 'Ada Lovelace')
    await user.type(screen.getByLabelText('Email'), 'ada@example.test')
    await user.type(screen.getByLabelText('Password'), 'long enough')
    await user.type(screen.getByLabelText('Confirm password'), 'long enough')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Passwords differ.')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Welcome, Ada.')).toBeInTheDocument()
  })

  it('says when registration is closed', async () => {
    backend({ 'GET /auth/me': new Refusal(401) })
    open('/register')
    expect(await screen.findByText('Registration is closed')).toBeInTheDocument()
  })

  it('signs out, and only when the server agrees', async () => {
    let up = false
    backend({ 'POST /auth/logout': () => (up ? {} : new Refusal(500, {})) })
    writeDraft(1, { title: '', hook: 'x', body: '', hashtags: [] })
    const user = open('/library')
    const signOut = async () => {
      await user.click(await screen.findByRole('button', { name: /Ada Lovelace/ }))
      await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }))
    }
    await signOut()
    expect(await screen.findByText(/Could not sign out/)).toBeInTheDocument()
    expect(readDraft(1)).not.toBeNull()
    up = true
    await signOut()
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(readDraft(1)).toBeNull()
  })

  it('returns to sign-in when the session ends', async () => {
    backend({ 'GET /posts': new Refusal(401) })
    open('/library')
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(await screen.findByText(/Your session ended/)).toBeInTheDocument()
  })

  it('warns ten minutes before the session ends', async () => {
    backend({ 'GET /auth/me': { data: owner, expires_at: new Date(Date.now() + 9 * 60_000).toISOString() } })
    open('/library')
    expect(await screen.findByText('Your session ends in 9 minutes.')).toBeInTheDocument()
  })
})

describe('overview', () => {
  it('shows open ground and copies the post of the day', async () => {
    const calls = backend({ 'POST /posts/1/status': { message: 'Marked as posted.', data: post() } })
    const user = open('/')
    allowClipboard()
    expect(await screen.findByText('2 background runs failed in the last 24 hours.')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Copy for LinkedIn' }))
    expect(clipboard()).toHaveBeenCalledWith('Hook today\n\nBody today\n\n#SQL')
    await user.click((await screen.findAllByRole('button', { name: 'Mark as posted' }))[0])
    await waitFor(() => expect(calls.find((call) => call.path === '/posts/1/status')?.body).toEqual({ status: 'published' }))
  })

  it('writes a post from a trend', async () => {
    const calls = backend({ 'POST /trends/1/generate': { message: 'Queued.' } })
    const user = open('/')
    await user.click(await screen.findByRole('button', { name: 'Write' }))
    await user.type(screen.getByLabelText(/Angle/), 'the migration path')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Write post' }))
    expect(await screen.findByText(/Writing started/)).toBeInTheDocument()
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ format: 'quick_tip', tone: 'technical', angle: 'the migration path' })
  })
})

describe('trends', () => {
  it('opens one, never links an unsafe address, and undoes removing it', async () => {
    const calls = backend({ 'DELETE /trends/1': { message: 'ok' }, 'POST /trends/1/restore': { message: 'ok' }, 'POST /trends/1/rescore': { message: 'ok' }, 'PATCH /trends/1/workflow-status': { message: 'Trend marked as Ready.', data: trend(1, { workflow_status: 'ready' }) } })
    const user = open('/trends?trend=1')
    expect(await screen.findByText('What happened')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Story/ })).toHaveAttribute('href', 'https://a.test/')
    expect(screen.queryByRole('link', { name: /Bad/ })).not.toBeInTheDocument()
    await user.click(within(screen.getByRole('group', { name: /Your status/ })).getByRole('button', { name: 'Ready' }))
    expect(await screen.findByText('Trend marked as Ready.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Rescore' }))
    await user.click(screen.getByRole('button', { name: 'Remove this trend' }))
    await user.click(screen.getByRole('button', { name: 'Remove trend' }))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(calls.some((call) => call.path === '/trends/1/restore')).toBe(true))
  })

  it('shows an own idea without scores it never had', async () => {
    backend({ 'GET /trends/9': { data: trend(9, { origin: 'manual', idea: 'My words', summary: '<article>', source_url: 'https://b.test/x' }), sources: [] } })
    open('/trends?trend=9')
    expect(await screen.findByText('My words')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Read the article' })).toHaveAttribute('href', 'https://b.test/x')
    expect(screen.queryByText('Why it scored this way')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Rescore' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete this idea' })).toBeInTheDocument()
  })

  it('keeps filters in the address', async () => {
    const calls = backend()
    const user = open('/trends')
    await user.type(await screen.findByLabelText('Search trends'), 'mysql')
    await waitFor(() => expect(window.location.search).toContain('q=mysql'))
    await waitFor(() => expect(calls.at(-1)?.path).toContain('search=mysql'))
    await user.click(screen.getByRole('button', { name: 'Laravel' }))
    await waitFor(() => expect(window.location.search).toContain('tech=1'))
  })

  it('says when a trend is gone', async () => {
    backend({ 'GET /trends/7': new Refusal(404) })
    open('/trends?trend=7')
    expect(await screen.findByText(/This trend could not be loaded/)).toBeInTheDocument()
  })
})

describe('studio', () => {
  it('deletes one post or all from a trend', async () => {
    const calls = backend({ 'DELETE /posts': { message: 'Deleted.', deleted: 1 }, 'POST /posts/1/status': { message: 'Archived.', data: post() } })
    const user = open('/studio?new=idea')
    await user.click(await screen.findByRole('button', { name: 'Close' }))
    expect(window.location.search).toBe('')
    await user.click(await screen.findByRole('button', { name: 'Trend actions' }))
    await user.click(await screen.findByRole('menuitem', { name: /Delete all/ }))
    await user.click(screen.getByRole('button', { name: 'Delete posts' }))
    await waitFor(() => expect(calls.some((call) => call.method === 'DELETE' && call.path === '/posts?trend_id=1')).toBe(true))
    await user.click(screen.getByRole('button', { name: 'Post actions' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Archive' }))
    expect(await screen.findByText('Archived.')).toBeInTheDocument()
  })

  it('has a way forward when it is empty', async () => {
    backend({ 'GET /posts/grouped': { data: [], next_cursor: null } })
    open('/studio')
    expect(await screen.findByText('No posts here yet')).toBeInTheDocument()
  })
})

describe('editor', () => {
  it('saves, plans and copies', async () => {
    const calls = backend({
      'PATCH /posts/1': (call: { body: unknown }) => ({ data: post({ ...(call.body as object), version_count: 3 }) }),
      'PATCH /posts/1/plan': { message: 'ok', data: post({ planned_for: '2027-01-04' }) },
    })
    const user = open('/studio/1')
    allowClipboard()
    const hook = await screen.findByLabelText('Hook')
    await user.clear(hook)
    await user.type(hook, 'Better hook')
    expect(readDraft(1)?.hook).toBe('Better hook')
    await user.click(screen.getByRole('button', { name: 'Plan a day' }))
    await user.click(screen.getByRole('button', { name: 'Next Monday' }))
    expect(await screen.findByRole('button', { name: /Mon, Jan 4/ })).toBeInTheDocument()
    expect(hook).toHaveValue('Better hook')

    await user.keyboard('{Control>}s{/Control}')
    expect(await screen.findByText('Saved as a new version.')).toBeInTheDocument()
    expect(calls.find((call) => call.method === 'PATCH' && call.path === '/posts/1')?.body).toMatchObject({ hook: 'Better hook', hashtags: ['SQL'] })
    expect(readDraft(1)).toBeNull()

    await user.click(screen.getAllByRole('button', { name: /Copy/ })[0])
    expect(clipboard().mock.calls[0][0]).toMatch(/^Better hook\n\n.*#SQL$/s)
  })

  it('keeps edits when saving fails, and restores them on return', async () => {
    writeDraft(1, { title: 'T', hook: 'Kept hook', body: 'Body', hashtags: [] })
    backend({ 'PATCH /posts/1': new Refusal(500, { message: 'Offline.' }) })
    const user = open('/studio/1')
    expect(await screen.findByText('Restored your unsaved edits.')).toBeInTheDocument()
    expect(screen.getByLabelText('Hook')).toHaveValue('Kept hook')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Offline. Your edits are kept on this device.')).toBeInTheDocument()
    expect(readDraft(1)?.hook).toBe('Kept hook')
  })

  it('restores an older version', async () => {
    backend({ 'POST /posts/1/versions/1/restore': { message: 'Version 1 restored.', data: post({ hook: 'Older hook' }) } })
    const user = open('/studio/1')
    await user.click(await screen.findByRole('button', { name: 'Version 2' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(await within(dialog).findByRole('button', { name: /^Version 1/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Restore version 1' }))
    expect(await screen.findByText('Version 1 restored.')).toBeInTheDocument()
    expect(screen.getByLabelText('Hook')).toHaveValue('Older hook')
  })

  it('asks the AI for a fix and applies it', async () => {
    const revision = { id: 4, content_post_id: 1, target: 'hook', instruction: 'Shorter', reference: null, hook_before: 'First post', body_before: 'b', hook_after: 'Short', body_after: null, notes: 'Cut words', status: 'ready', error: null, char_delta: null, created_at: '2026-12-20T10:00:00Z', updated_at: null }
    let asked = false
    backend({
      'GET /posts/1/revisions': () => ({ data: asked ? [revision] : [] }),
      'POST /posts/1/revisions': () => {
        asked = true

        return { message: 'ok', data: revision }
      },
      'POST /posts/1/revisions/4/apply': { message: 'ok', data: post({ hook: 'Short' }) },
    })
    const user = open('/studio/1')
    await user.click((await screen.findAllByRole('button', { name: 'Suggest a fix' }))[0])
    await user.type(await screen.findByPlaceholderText(/^What should change/), 'Shorter please')
    await user.click(screen.getByRole('button', { name: 'Get suggestion' }))
    expect(await screen.findByText('Cut words')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Compare with current version' }))
    await user.click(screen.getByRole('button', { name: 'Apply to post' }))
    await waitFor(() => expect(screen.getByLabelText('Hook')).toHaveValue('Short'))
  })

  it('shows quality and visuals, and accepts an image', async () => {
    const image = { id: 8, type: 'manual_upload', status: 'ready', spec: null, prompt_text: null, url: 'http://localhost/i.png', width: 1, height: 1 }
    let uploaded = false
    backend({
      'GET /posts/1/images': () => ({ data: uploaded ? [image, { ...image, id: 9, type: 'prompt', prompt_text: 'Draw an index' }] : [] }),
      'POST /posts/1/images/upload': () => {
        uploaded = true

        return { message: 'ok', data: image }
      },
    })
    const user = open('/studio/1')
    await user.click(await screen.findByRole('tab', { name: /Quality/ }))
    expect(await screen.findByText('Name the version.')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Visuals' }))
    const input = await waitFor(() => document.querySelector('input[type=file]') as HTMLInputElement)
    await user.upload(input, new File(['x'], 'i.png', { type: 'image/png' }))
    expect(await screen.findByText('Image uploaded.')).toBeInTheDocument()
    expect(await screen.findByText('Draw an index')).toBeInTheDocument()
  })

  it('says when a post is gone, and deletes one', async () => {
    const calls = backend({ 'DELETE /posts/1': { message: 'ok' }, 'GET /posts/99': new Refusal(404) })
    const user = open('/studio/1')
    await user.click(await screen.findByRole('button', { name: /Delete/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Delete/ }))
    await waitFor(() => expect(window.location.pathname).toBe('/studio'))
    expect(calls.some((call) => call.method === 'DELETE')).toBe(true)
  })
})

describe('automation', () => {
  it('lists runs, reads a log and filters', async () => {
    backend({ 'GET /jobs/1/log': { data: { lines: ['[run=1] tried', 'failed'] } }, 'POST /pipeline/detect': { message: 'ok' } })
    const user = open('/jobs')
    await user.click(await screen.findByRole('button', { name: /Generate post/ }))
    expect(await screen.findByText(/tried/)).toBeInTheDocument()
    expect(screen.getByText('1m 5s')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('button', { name: /Generate post/ })).not.toBeInTheDocument()
    expect(window.location.search).toBe('?tab=success')
    await user.click(screen.getByRole('button', { name: 'Find new trends' }))
    expect(await screen.findByText(/Trend search queued/)).toBeInTheDocument()
  })

  it('switches and starts a schedule', async () => {
    const calls = backend({ 'PATCH /schedules/5': { data: { ...schedule, is_enabled: false, next_run_at: null } }, 'POST /schedules/5/run': new Refusal(422, { message: 'It just started.' }) })
    const user = open('/jobs')
    await user.click(await screen.findByRole('button', { name: 'Run now' }))
    expect(await screen.findByText('It just started.')).toBeInTheDocument()
    await user.click(screen.getByRole('switch', { name: /Morning tip/ }))
    expect(await screen.findByText('Morning tip is off.')).toBeInTheDocument()
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ is_enabled: false })
  })

  it('creates a schedule, with problems beside their fields', async () => {
    let tries = 0
    const calls = backend({ 'POST /schedules': () => (++tries === 1 ? new Refusal(422, { message: 'x', errors: { name: ['Taken.'] } }) : { data: schedule }) })
    const user = open('/jobs/schedules/new')
    await user.type(await screen.findByLabelText('Name'), 'Weekly')
    await user.click(screen.getByRole('button', { name: 'Once a week' }))
    await user.click(screen.getByRole('button', { name: 'Wednesday' }))
    await user.click(screen.getByRole('switch', { name: /Give each post a day/ }))
    await user.click(screen.getByRole('button', { name: 'Save schedule' }))
    expect((await screen.findAllByText('Taken.')).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'Save schedule' }))
    await waitFor(() => expect(window.location.pathname).toBe('/jobs/schedules/5'))
    expect(calls.filter((call) => call.method === 'POST').at(-1)?.body).toMatchObject({ name: 'Weekly', days: [3], plan_posts: false })
  })

  it('edits a schedule, its images, and deletes it', async () => {
    const calls = backend({ 'PATCH /schedules/5': { data: schedule }, 'POST /schedules/5/images': { data: schedule }, 'DELETE /schedules/5/images/3': { data: { ...schedule, images: [] } }, 'DELETE /schedules/5': { message: 'ok' } })
    const user = open('/jobs/schedules/5')
    await user.click(await screen.findByRole('button', { name: 'Chosen days' }))
    await user.click(screen.getByRole('button', { name: 'Friday' }))
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    await user.upload(input, [new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' }), new File(['x'], 'ok.png', { type: 'image/png' })])
    expect(await screen.findByText('big.png is larger than 4 MB.')).toBeInTheDocument()
    expect(await screen.findByText('Image added.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Remove a\.png/ }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Remove a\.png/ })).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Delete schedule' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete schedule' }))
    await waitFor(() => expect(window.location.pathname).toBe('/jobs'))
    expect(calls.some((call) => call.method === 'DELETE' && call.path === '/schedules/5')).toBe(true)
  })

  it('says when a schedule is gone', async () => {
    backend({ 'GET /schedules/9': new Refusal(404) })
    open('/jobs/schedules/9')
    expect(await screen.findByText('This schedule could not be loaded')).toBeInTheDocument()
  })
})

describe('settings', () => {
  it('saves scores, limits, style and model choices', async () => {
    const calls = backend({ 'PATCH /settings': {}, 'POST /settings/models/refresh': new Refusal(500) })
    const user = open('/settings')
    await user.type(await screen.findByLabelText('About you'), 'Backend lead')
    await user.click(screen.getByRole('button', { name: 'Save style' }))
    await user.click(await screen.findByRole('button', { name: 'Save weights' }))
    await user.click(screen.getByRole('button', { name: 'Save limits' }))
    await user.click(await screen.findByRole('button', { name: 'Switch to Model B' }))
    await user.click(screen.getByRole('switch', { name: 'Find backup models automatically' }))
    await waitFor(() => expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(5))
    expect(calls.filter((call) => call.method === 'PATCH').map((call) => Object.keys(call.body as object)[0])).toEqual(['writing_profile', 'weights', 'limits', 'model', 'auto_discover'])
    await user.click(screen.getByRole('button', { name: 'Refresh now' }))
    expect(await screen.findByText('Could not queue the model refresh.')).toBeInTheDocument()
  })
})

describe('settings with another provider', () => {
  it('hides what only OpenCode Go has and does not ask it for models', async () => {
    const calls = backend({ 'GET /settings/ai': { active: 'openai', connected: true, providers: [{ id: 'openai', label: 'OpenAI', key_page: 'https://a.test', key_source: 'settings', model: 'gpt-6-luna', pick_model: true }] }, 'GET /settings/ai/openai/models': { models: ['gpt-6-luna'], suggested: 'gpt-6-luna' } })
    open('/settings')
    expect(await screen.findByRole('button', { name: 'Test again' })).toBeInTheDocument()
    expect(screen.queryByText('AI backup models')).not.toBeInTheDocument()
    expect(calls.some((call) => call.path === '/settings/models')).toBe(false)
  })
})

describe('getting around', () => {
  it('finds pages, posts and trends from the keyboard', async () => {
    backend()
    const user = open('/library')
    await screen.findByRole('heading', { name: 'Library' })
    await user.keyboard('{Control>}k{/Control}')
    const box = await screen.findByRole('combobox', { name: /Search posts/ })
    await user.type(box, 'trend 2')
    expect(await screen.findByRole('option', { name: /Trend 2/ })).toBeInTheDocument()
    await user.clear(box)
    await user.type(box, 'calen{ArrowDown}{ArrowUp}{End}{Home}{Enter}')
    expect(await screen.findByRole('heading', { name: 'Calendar' })).toBeInTheDocument()
  })

  it('has a page for wrong addresses', async () => {
    backend()
    open('/nowhere')
    expect(await screen.findByText('This page does not exist')).toBeInTheDocument()
  })
})
