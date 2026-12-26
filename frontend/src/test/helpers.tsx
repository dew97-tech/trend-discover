import type { ReactElement } from 'react'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThemeProvider } from 'next-themes'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { ContentPost } from '@/features/trends/api'

export interface Call {
  method: string
  path: string
  body: unknown
}

type Answer = unknown | ((call: Call) => unknown)

/** An answer with a status other than 200. */
export class Refusal {
  readonly status: number
  readonly body: unknown

  constructor(status: number, body: unknown = {}) {
    this.status = status
    this.body = body
  }
}

/** Stands in for the API. Keys look like "GET /posts"; the query string is ignored. */
export function serve(routes: Record<string, Answer>): Call[] {
  const calls: Call[] = []
  document.cookie = 'XSRF-TOKEN=token'

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = url.replace(/^\/api/, '')
      const call = { method: init.method ?? 'GET', path, body: typeof init.body === 'string' ? JSON.parse(init.body) : (init.body ?? null) }
      calls.push(call)

      const key = `${call.method} ${path.split('?')[0]}`
      if (!(key in routes)) throw new Error(`Unexpected request: ${key}`)
      const answer = routes[key]
      const result = await (typeof answer === 'function' ? answer(call) : answer)
      const [status, body] = result instanceof Refusal ? [result.status, result.body] : [200, result]

      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    }),
  )

  return calls
}

function Where() {
  const { pathname, search } = useLocation()

  return <output data-testid="where">{pathname + search}</output>
}

/** Renders a screen inside everything the app gives it. */
export function show(ui: ReactElement, at = '/') {
  const user = userEvent.setup()
  const view = render(
    <ThemeProvider attribute="class">
      <TooltipProvider>
        <MemoryRouter initialEntries={[at]}>
          <Routes>
            <Route path="*" element={ui} />
          </Routes>
          <Where />
          <Toaster />
        </MemoryRouter>
      </TooltipProvider>
    </ThemeProvider>,
  )

  return { user, ...view }
}

export function post(attributes: Partial<ContentPost> = {}): ContentPost {
  return {
    id: 1,
    trend_id: 1,
    trend: { id: 1, title: 'A trend', origin: 'collected', source_url: null },
    title: 'Title',
    hook: 'First post',
    body: 'Body',
    format: 'quick_tip',
    tone: 'technical',
    status: 'ready',
    quality_score: 80,
    quality_breakdown: null,
    word_count: 10,
    generated_at: '2026-12-20T10:00:00Z',
    ...attributes,
  }
}
