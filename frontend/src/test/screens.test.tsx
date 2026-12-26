import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SystemStatusBanner } from '@/components/layout/SystemStatusBanner'
import { CalendarPage } from '@/features/calendar/CalendarPage'
import { IdeaDialog } from '@/features/ideas/IdeaDialog'
import { LibraryPage } from '@/features/library/LibraryPage'
import { NotificationBell } from '@/features/notifications/NotificationBell'
import { NotificationsCard } from '@/features/notifications/NotificationsCard'
import { useNotices } from '@/features/notifications/use-notices'
import { AiProviderCard } from '@/features/settings/AiProviderCard'
import { AppearanceCard } from '@/features/settings/AppearanceCard'
import { FocusCard } from '@/features/settings/FocusCard'
import { SourcesCard } from '@/features/settings/SourcesCard'
import { getPendingGenerations } from '@/features/trends/api'
import { addDays, formatDay, toDay } from '@/lib/days'
import { Refusal, post, serve, show } from './helpers'

const today = toDay(new Date())

describe('writing from an idea', () => {
  const dialog = (props = {}) => <IdeaDialog open onOpenChange={vi.fn()} onQueued={vi.fn()} {...props} />

  it('sends the idea and follows the post being written', async () => {
    const calls = serve({ 'POST /ideas': { message: 'Writing started.', trend_id: 9 } })
    const onQueued = vi.fn()
    const onOpenChange = vi.fn()
    const { user } = show(dialog({ onQueued, onOpenChange }))

    expect(screen.getByRole('button', { name: 'Write post' })).toBeDisabled()
    await user.type(screen.getByLabelText('Your idea'), '  We deleted half our indexes.  ')
    await user.click(screen.getByRole('button', { name: 'Write post' }))

    await waitFor(() => expect(onQueued).toHaveBeenCalledOnce())
    expect(calls[0].body).toEqual({ text: 'We deleted half our indexes.', url: null, format: null, tone: 'technical' })
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(getPendingGenerations()[0].trendId).toBe(9)
  })

  it('shows the problem beside its field and keeps the text', async () => {
    serve({ 'POST /ideas': new Refusal(422, { message: 'x', errors: { url: ['That site could not be found.'] } }) })
    const { user } = show(dialog())
    await user.type(screen.getByLabelText('Your idea'), 'An idea')
    await user.type(screen.getByLabelText('Link'), 'https://nope.test')
    await user.click(screen.getByRole('button', { name: 'Write post' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('That site could not be found.')
    expect(screen.getByLabelText('Link')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Your idea')).toHaveValue('An idea')
  })

  it('reports other failures', async () => {
    serve({ 'POST /ideas': new Refusal(500, { message: 'Server trouble' }) })
    const { user } = show(dialog())
    await user.type(screen.getByLabelText('Your idea'), 'An idea')
    await user.click(screen.getByRole('button', { name: 'Write post' }))
    expect(await screen.findByText('Server trouble')).toBeInTheDocument()
  })
})

describe('calendar', () => {
  const item = (id: number, title: string, extra = {}) => ({
    id, title, status: 'ready', format: 'quick_tip', planned_for: null, published_at: null, ...extra,
  })
  const calendar = () => ({
    planned: [item(1, 'Planned one', { planned_for: today })],
    posted: [item(2, 'Posted one', { status: 'published', published_at: new Date().toISOString() })],
    unplanned: [item(3, 'Free one'), item(4, 'Other one', { status: 'review' })],
  })

  it('gives a post a day by keyboard, and undoes it', async () => {
    const calls = serve({ 'GET /calendar': calendar, 'PATCH /posts/3/plan': { message: 'ok', data: {} } })
    const { user } = show(<CalendarPage />)
    await user.click(await screen.findByRole('button', { name: /^Free one/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Tomorrow' }))

    expect(await screen.findByText(`Planned for ${formatDay(addDays(today, 1))}.`)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() =>
      expect(calls.filter((call) => call.method === 'PATCH').map((call) => call.body)).toEqual([
        { planned_for: addDays(today, 1) },
        { planned_for: null },
      ]),
    )
  })

  it('moves a post by dragging', async () => {
    let saved = calendar()
    const calls = serve({
      'GET /calendar': () => saved,
      'PATCH /posts/3/plan': () => {
        const moved = item(3, 'Free one', { planned_for: '2099-06-15' })
        saved = { ...saved, planned: [moved], unplanned: [] }

        return { message: 'ok', data: moved }
      },
    })
    const { container } = show(<CalendarPage />, '/?month=2099-06')
    const chip = await screen.findByRole('button', { name: /^Free one/ })
    const data = new Map<string, string>()
    const dataTransfer = {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      get types() {
        return [...data.keys()]
      },
    }
    const cell = container.querySelector('time[datetime="2099-06-15"]')?.closest('td') as HTMLElement
    fireEvent.dragStart(chip, { dataTransfer })
    fireEvent.dragOver(cell, { dataTransfer })
    expect(cell.className).toContain('bg-signal-soft')
    fireEvent.drop(cell, { dataTransfer })
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'GET' }))
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ planned_for: '2099-06-15' })
    expect(within(cell).getByText('Free one')).toBeInTheDocument()

    // Back to Not planned, which is also a place to drop.
    const side = screen.getByRole('heading', { name: 'Not planned' }).closest('[data-slot=card]') as HTMLElement
    fireEvent.dragOver(side, { dataTransfer })
    fireEvent.drop(side, { dataTransfer })
    await waitFor(() => expect(calls.filter((call) => call.method === 'PATCH').at(-1)?.body).toEqual({ planned_for: null }))
  })

  it('refuses a drop on a past day', async () => {
    const calls = serve({ 'GET /calendar': calendar })
    const { container } = show(<CalendarPage />, '/?month=2020-02')
    await screen.findByRole('button', { name: /^Free one/ })
    const cell = container.querySelector('time[datetime="2020-02-12"]')?.closest('td') as HTMLElement
    const dataTransfer = { types: ['application/x-td-post'], getData: () => '3' }
    fireEvent.dragOver(cell, { dataTransfer })
    fireEvent.drop(cell, { dataTransfer })
    expect(calls.every((call) => call.method === 'GET')).toBe(true)
  })

  it('puts the post back when saving fails', async () => {
    serve({ 'GET /calendar': calendar, 'PATCH /posts/3/plan': new Refusal(500, { message: 'No luck' }) })
    const { user } = show(<CalendarPage />)
    await user.click(await screen.findByRole('button', { name: /^Free one/ }))
    await user.click(screen.getByRole('button', { name: 'Today', hidden: false }))
    expect(await screen.findByText('No luck')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Not planned' }).closest('[data-slot=card]')).toHaveTextContent('Free one'))
  })

  it('fills a day, marks as posted and changes month', async () => {
    const calls = serve({
      'GET /calendar': calendar,
      'PATCH /posts/4/plan': { message: 'ok', data: {} },
      'POST /posts/1/status': { message: 'Marked as posted.', data: {} },
      'PATCH /posts/1/status': { message: 'Marked as posted.', data: {} },
    })
    const { user } = show(<CalendarPage />)
    await user.click(await screen.findByRole('button', { name: `Add a post on ${formatDay(today)}` }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Other one/ }))
    await waitFor(() => expect(calls.some((call) => call.path === '/posts/4/plan')).toBe(true))

    await user.click(await screen.findByRole('button', { name: /^Planned one/ }))
    await user.click(screen.getByRole('button', { name: 'Mark as posted' }))
    expect(await screen.findByText('Marked as posted.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Next month' }))
    expect(screen.getByTestId('where').textContent).toMatch(/\?month=\d{4}-\d{2}/)
    await user.click(screen.getByRole('button', { name: 'Today' }))
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
    await user.click((await screen.findAllByRole('button', { name: /^Posted one/ }))[0])
    expect(screen.getByTestId('where')).toHaveTextContent('/studio/2')
  })

  it('offers a retry, and says when nothing waits', async () => {
    let up = false
    serve({ 'GET /calendar': () => (up ? { planned: [], posted: [], unplanned: [] } : new Refusal(500)) })
    const { user } = show(<CalendarPage />)
    const retry = await screen.findByRole('button', { name: /try again/i })
    up = true
    await user.click(retry)
    expect(await screen.findByText('Every finished post has a day.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: `Add a post on ${formatDay(today)}` }))
    await user.click(screen.getByRole('button', { name: 'Write from your idea' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/studio?new=idea')
  })

  it('is a list on phones and flags days that were missed', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (media) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }) as unknown as MediaQueryList,
    )
    serve({ 'GET /calendar': { planned: [item(1, 'Late one', { planned_for: '2020-02-10' })], posted: [], unplanned: [] } })
    show(<CalendarPage />, '/?month=2020-02')
    expect(await screen.findByRole('button', { name: /Late one.*Not posted yet/ })).toBeInTheDocument()
    expect(screen.getAllByRole('region', { name: /Feb/ })).toHaveLength(1)
  })
})

describe('library, several posts at once', () => {
  const posts = [1, 2, 3, 4].map((id) => post({ id, hook: `Post ${id}` }))
  const list = { data: posts, meta: { next_cursor: null } }

  it('picks a range, changes it and undoes it', async () => {
    const undo = [{ id: 1, status: 'ready', published_at: null }]
    const calls = serve({
      'GET /posts': list,
      'POST /posts/bulk': { changed: 3, message: '3 posts archived.', undo },
      'POST /posts/bulk/undo': { message: 'Undone.' },
    })
    const { user } = show(<LibraryPage />)
    await user.click(await screen.findByLabelText('Select Post 1'))
    await user.keyboard('{Shift>}')
    await user.click(screen.getByLabelText('Select Post 3'))
    await user.keyboard('{/Shift}')
    expect(screen.getByText('3 selected')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Archive' }))
    expect(await screen.findByText('3 posts archived.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Undone.')).toBeInTheDocument()
    const writes = calls.filter((call) => call.method === 'POST').map((call) => call.body)
    expect(writes).toEqual([{ ids: [1, 2, 3], action: 'status', status: 'archived' }, { posts: undo }])
    expect(screen.getByText('Select all 4')).toBeInTheDocument()
  })

  it('selects all, asks before deleting, and clears', async () => {
    const calls = serve({ 'GET /posts': list, 'POST /posts/bulk': { changed: 4, message: '4 posts deleted.', undo: [] } })
    const { user } = show(<LibraryPage />)
    const all = await screen.findByLabelText('Select all 4')
    await user.click(all)
    await user.click(all)
    expect(screen.getByText('Select all 4')).toBeInTheDocument()
    await user.click(all)
    await user.click(screen.getByRole('button', { name: 'Delete 4 selected' }))
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Delete posts' }))
    expect(await screen.findByText('4 posts deleted.')).toBeInTheDocument()
  })

  it('sets a status from the menu and reports failures', async () => {
    serve({ 'GET /posts': list, 'POST /posts/bulk': new Refusal(500, { message: 'Nope' }) })
    const { user } = show(<LibraryPage />)
    await user.click(await screen.findByLabelText('Select Post 2'))
    await user.click(screen.getByRole('button', { name: 'Set status' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Mark ready' }))
    expect(await screen.findByText('Nope')).toBeInTheDocument()
    expect(screen.getByText('1 selected')).toBeInTheDocument()
  })
})

describe('notifications', () => {
  const settings = {
    post_ready: true, writing_failed: true, email_enabled: false, email: null, email_ready: false, telegram_enabled: false, telegram_bot: null,
  }

  function Bell() {
    const { notices, unread, markRead } = useNotices()

    return <NotificationBell notices={notices} unread={unread} onOpen={markRead} />
  }

  it('counts new ones and marks them read when opened', async () => {
    const notice = { id: 7, type: 'post_ready', title: 'Your post is ready', body: 'Hook', path: '/studio/3', read: false, created_at: '2026-12-25T10:00:00Z' }
    const calls = serve({ 'GET /notifications': { unread: 1, data: [notice] }, 'POST /notifications/read': { unread: 0 } })
    const { user } = show(<Bell />)
    await user.click(await screen.findByRole('button', { name: 'Notifications, 1 new' }))
    await user.click(await screen.findByRole('menuitem', { name: /Your post is ready/ }))
    expect(screen.getByTestId('where')).toHaveTextContent('/studio/3')
    expect(calls.at(-1)).toMatchObject({ body: { up_to: 7 } })
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument()
  })

  it('explains an empty list', async () => {
    serve({ 'GET /notifications': { unread: 0, data: [] } })
    const { user } = show(<Bell />)
    await user.click(screen.getByRole('button', { name: 'Notifications' }))
    expect(await screen.findByText(/Nothing yet/)).toBeInTheDocument()
  })

  it('saves what to hear about, the email address, and sends a test', async () => {
    let now = { ...settings }
    const calls = serve({
      'GET /notifications/settings': settings,
      'PATCH /notifications/settings': (call: { body: unknown }) => (now = { ...now, ...(call.body as object) }),
      'POST /notifications/test': { message: 'Test sent.' },
    })
    const { user } = show(<NotificationsCard />)
    expect(await screen.findByText(/No mail server is set up/)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Email' })).toBeDisabled()
    await user.click(screen.getByRole('switch', { name: 'A post is ready to read' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'A post is ready to read' })).not.toBeChecked())
    await user.type(screen.getByLabelText('Email address'), 'me@example.test')
    await user.click(screen.getByRole('button', { name: 'Save address' }))
    await user.click(await screen.findByRole('button', { name: 'Send a test' }))
    expect(await screen.findByText('Test sent.')).toBeInTheDocument()
    expect(calls.filter((call) => call.method === 'PATCH').map((call) => call.body)).toEqual([
      { post_ready: false },
      { email: 'me@example.test', email_enabled: true },
    ])
  })

  it('connects Telegram, shows why it failed first, and disconnects', async () => {
    let tries = 0
    const connected = { ...settings, telegram_enabled: true, telegram_bot: 'my_bot' }
    serve({
      'GET /notifications/settings': settings,
      'POST /notifications/telegram': () => (++tries === 1 ? new Refusal(422, { message: 'Send it any message first.' }) : connected),
      'DELETE /notifications/telegram': settings,
      'POST /notifications/test': new Refusal(422, { message: 'The bot was blocked.' }),
    })
    const { user } = show(<NotificationsCard />)
    await user.type(await screen.findByLabelText('Bot token'), '1:x')
    await user.click(screen.getByRole('button', { name: 'Connect' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Send it any message first.')
    await user.click(screen.getByRole('button', { name: 'Connect' }))
    expect(await screen.findByText('Connected to @my_bot.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Send a test' }))
    expect(await screen.findByText('The bot was blocked.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(await screen.findByLabelText('Bot token')).toHaveValue('')
  })

  it('says when the browser blocks pop-ups', async () => {
    vi.stubGlobal('Notification', { permission: 'denied', requestPermission: async () => 'denied' })
    serve({ 'GET /notifications/settings': settings })
    const { user } = show(<NotificationsCard />)
    await user.click(await screen.findByRole('switch', { name: 'Pop-ups from this browser' }))
    expect(await screen.findByText(/The browser blocked pop-ups/)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Pop-ups from this browser' })).not.toBeChecked()
  })
})

describe('settings', () => {
  const taxonomy = {
    categories: [{ id: 1, name: 'Databases', slug: 'databases' }],
    technologies: [
      { id: 1, name: 'Docker', slug: 'docker', category_id: null },
      { id: 2, name: 'React', slug: 'react', category_id: null },
    ],
    // One that no longer exists must not block saving.
    focus: { technology_slugs: ['react', 'gone'], category_slugs: [] },
  }

  it('saves chosen topics', async () => {
    const calls = serve({ 'GET /taxonomy': taxonomy, 'PATCH /settings': (call: { body: unknown }) => call.body })
    const { user } = show(<FocusCard />)
    const save = await screen.findByRole('button', { name: 'Save topics' })
    expect(save).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Docker' }))
    await user.click(screen.getByRole('button', { name: 'Databases' }))
    await user.click(save)
    expect(await screen.findByText(/Topics saved/)).toBeInTheDocument()
    expect(calls.at(-1)?.body).toEqual({ focus: { technology_slugs: ['react', 'docker'], category_slugs: ['databases'] } })
    expect(save).toBeDisabled()
  })

  it('adds and removes technologies, and undo restores the focus too', async () => {
    const calls = serve({
      'GET /taxonomy': taxonomy,
      'POST /technologies': (call: { body: unknown }) => {
        const { name } = call.body as { name: string }

        return { message: `${name} added.`, data: { id: name === 'React' ? 2 : 9, name, slug: name.toLowerCase(), category_id: null } }
      },
      'DELETE /technologies/2': { message: 'React removed.' },
      'PATCH /settings': (call: { body: unknown }) => call.body,
    })
    const { user } = show(<FocusCard />)
    await user.type(await screen.findByLabelText('Add a technology'), 'Go{Enter}')
    expect(await screen.findByRole('button', { name: 'Go' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit list' }))
    await user.click(screen.getByRole('button', { name: 'Remove React' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove React' })).not.toBeInTheDocument())
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(calls.at(-1)?.body).toEqual({ focus: { technology_slugs: ['react'], category_slugs: [] } }))
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByRole('button', { name: 'React' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('follows and unfollows feeds, and shows broken ones', async () => {
    const feed = (name: string, problem: string | null = null) => ({ name, url: `https://${name}.test`, problem })
    const blogs = { id: 1, name: 'engineering-rss', type: 'rss', is_enabled: true, items_count: 1, feeds: [feed('good'), feed('bad', 'It is gone.')] }
    let tries = 0
    const calls = serve({
      'GET /sources': { data: [blogs, { id: 2, name: 'github', type: 'github', is_enabled: true, items_count: 5, feeds: null }] },
      'POST /feeds': () =>
        ++tries === 1
          ? new Refusal(422, { message: 'No feed was found.', errors: {} })
          : { message: 'Following new.', data: { ...blogs, feeds: [feed('good'), feed('new')] } },
      'DELETE /sources/1/feeds': { message: 'Feed removed.', data: { ...blogs, feeds: [feed('good')] } },
      'PATCH /sources/2': {},
    })
    const { user } = show(<SourcesCard />)
    expect(await screen.findByText('It is gone.')).toBeVisible()
    await user.type(screen.getByLabelText('Follow a blog or YouTube channel'), 'x.test{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('No feed was found.')
    await user.click(screen.getByRole('button', { name: 'Follow' }))
    expect(await screen.findByRole('button', { name: 'Stop following new' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Stop following new' }))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ body: { url: 'https://new.test', name: 'new' } }))
    await user.click(screen.getByRole('switch', { name: 'Collect from GitHub' }))
    expect(await screen.findByText('GitHub turned off.')).toBeInTheDocument()
  })

  it('switches theme and mode at once', async () => {
    const { user } = show(<AppearanceCard />)
    await user.click(screen.getByRole('radio', { name: /Plum/ }))
    expect(document.documentElement.dataset.palette).toBe('plum')
    await user.click(screen.getByRole('button', { name: 'Dark' }))
    expect(document.documentElement).toHaveClass('dark')
  })
})

describe('choosing the AI', () => {
  const provider = (id: string, label: string, extra = {}) => ({
    id, label, key_page: `https://${id}.test/keys`, key_source: null, model: null, pick_model: id !== 'opencode_go', ...extra,
  })
  const start = { active: 'opencode_go', connected: false, providers: [provider('opencode_go', 'OpenCode Go', { model: 'a' }), provider('openai', 'OpenAI')] }
  const withKey = { ...start, providers: [start.providers[0], provider('openai', 'OpenAI', { key_source: 'settings' })] }
  const inUse = { active: 'openai', connected: true, providers: [start.providers[0], provider('openai', 'OpenAI', { key_source: 'settings', model: 'gpt-6-luna' })] }

  it('adds a key, tests the suggested model and switches', async () => {
    let keyTries = 0
    let useTries = 0
    const calls = serve({
      'GET /settings/ai': start,
      'PUT /settings/ai/openai/key': () => (++keyTries === 1 ? new Refusal(422, { message: 'OpenAI did not accept the API key.' }) : withKey),
      'GET /settings/ai/openai/models': { models: ['gpt-6.3-astra', 'gpt-6-luna'], suggested: 'gpt-6-luna' },
      'POST /settings/ai/openai/activate': () => (++useTries === 1 ? new Refusal(422, { message: 'Your account may be out of credit.' }) : inUse),
    })
    const onActive = vi.fn()
    const { user } = show(<AiProviderCard onActive={onActive} />)

    await user.click(await screen.findByRole('radio', { name: /OpenAI/ }))
    expect(screen.getByRole('link', { name: 'Get a key' })).toHaveAttribute('href', 'https://openai.test/keys')
    await user.type(screen.getByLabelText('OpenAI API key'), 'sk-1')
    await user.click(screen.getByRole('button', { name: 'Save key' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('did not accept')
    expect(screen.getByLabelText('OpenAI API key')).toHaveValue('sk-1')

    await user.click(screen.getByRole('button', { name: 'Save key' }))
    expect(await screen.findByText('Key saved')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent('gpt-6-luna'))

    await user.click(screen.getByRole('button', { name: 'Test and use OpenAI' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('out of credit')
    await user.click(screen.getByRole('button', { name: 'Test and use OpenAI' }))
    expect(await screen.findByRole('button', { name: 'Test again' })).toBeEnabled()
    expect(screen.getByText(/New posts are written with it/)).toBeInTheDocument()
    expect(calls.at(-1)?.path).toContain('/settings/ai/openai')
    expect(calls.filter((call) => call.method === 'POST').at(-1)?.body).toEqual({ model: 'gpt-6-luna' })
    expect(onActive).toHaveBeenLastCalledWith('openai')
  })

  it('goes back to OpenCode Go with the key from .env', async () => {
    const env = { ...inUse, providers: [provider('opencode_go', 'OpenCode Go', { key_source: 'env', model: 'a' }), inUse.providers[1]] }
    const calls = serve({
      'GET /settings/ai': env,
      'GET /settings/ai/openai/models': { models: [], suggested: null },
      'POST /settings/ai/opencode_go/activate': { ...env, active: 'opencode_go' },
      'DELETE /settings/ai/openai/key': env,
    })
    const { user } = show(<AiProviderCard onActive={vi.fn()} />)
    // The model in use stays visible although the account no longer lists it.
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent('gpt-6-luna'))
    await user.click(screen.getByRole('button', { name: 'Remove key' }))
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove key' }))
    expect(await screen.findByText('OpenAI key removed.')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /OpenCode Go/ }))
    expect(screen.getByText('backend/.env')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Use another key' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Test and use OpenCode Go' }))
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'POST', body: {} }))
    expect(await screen.findByRole('button', { name: 'Test again' })).toBeInTheDocument()
  })

  it('stays on the chosen provider when settings arrive again', async () => {
    let answer = (_: unknown) => {}
    let loads = 0
    serve({ 'GET /settings/ai': () => (++loads === 1 ? start : new Promise((resolve) => (answer = resolve))) })
    // As in development, where React loads everything twice.
    configure({ reactStrictMode: true })
    const { user } = show(<AiProviderCard onActive={vi.fn()} />)
    configure({ reactStrictMode: false })
    await user.click(await screen.findByRole('radio', { name: /OpenAI/ }))
    await act(async () => {
      answer(start)
      // Long enough for the answer to be read and shown.
      await new Promise((done) => setTimeout(done, 50))
    })
    expect(loads).toBe(2)
    expect(screen.getByLabelText('OpenAI API key')).toBeInTheDocument()
  })

  it('reads the models again after a rejected key is replaced', async () => {
    let good = false
    serve({
      'GET /settings/ai': withKey,
      'GET /settings/ai/openai/models': () => (good ? { models: ['gpt-6-luna'], suggested: 'gpt-6-luna' } : new Refusal(422, { message: 'OpenAI did not accept the API key.' })),
      'PUT /settings/ai/openai/key': () => {
        good = true

        return withKey
      },
    })
    const { user } = show(<AiProviderCard onActive={vi.fn()} />)
    await user.click(await screen.findByRole('radio', { name: /OpenAI/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('did not accept')
    await user.click(screen.getByRole('button', { name: 'Replace key' }))
    await user.type(screen.getByLabelText('OpenAI API key'), 'sk-2{Enter}')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent('gpt-6-luna'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('explains models that could not be loaded, and a page that failed', async () => {
    let up = false
    serve({ 'GET /settings/ai': () => (up ? inUse : new Refusal(500)), 'GET /settings/ai/openai/models': new Refusal(422, { message: 'OpenAI has a problem right now.' }) })
    const { user } = show(<AiProviderCard onActive={vi.fn()} />)
    up = true
    await user.click(await screen.findByRole('button', { name: /try again/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('OpenAI has a problem right now.')
  })

  it('warns on every page while no AI is connected, until one is', async () => {
    let connected = false
    serve({ 'GET /system/status': () => ({ scheduler: { running: true }, worker: { running: true }, ai: { connected }, waiting_jobs: 0 }) })
    show(<SystemStatusBanner />)
    expect(await screen.findByRole('link', { name: 'Add an API key' })).toHaveAttribute('href', '/settings#ai')
    connected = true
    window.dispatchEvent(new Event('ai:changed'))
    await waitFor(() => expect(screen.queryByText(/no AI is connected/)).not.toBeInTheDocument())
  })
})

describe('warning when a program is not running', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
  })

  it.each([
    [false, false, 'php artisan dev'],
    [false, true, 'php artisan schedule:work'],
    [true, false, 'php artisan queue:work'],
  ])('scheduler %s, worker %s: %s', async (scheduler, worker, command) => {
    serve({ 'GET /system/status': { scheduler: { running: scheduler }, worker: { running: worker }, ai: { connected: false }, waiting_jobs: 2 } })
    const { user } = show(<SystemStatusBanner />)
    expect(await screen.findByRole('button', { name: `Copy ${command}` })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Hide/ }))
    expect(screen.queryByText(command)).not.toBeInTheDocument()
  })
})
