export interface AuthUser {
  id: number
  name: string
  email: string
}

export class ApiError extends Error {
  readonly status: number
  readonly errors?: Record<string, string[]>

  constructor(status: number, message: string, errors?: Record<string, string[]>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.errors = errors
  }
}

// Earlier versions kept the bearer token in localStorage, where any injected
// script could read it. Sessions now live in an HttpOnly cookie.
for (const key of ['td_token', 'td_expires_at', 'td_user']) localStorage.removeItem(key)

function csrfToken(): string | null {
  const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/)

  return match ? decodeURIComponent(match[1]) : null
}

async function refreshCsrfToken(): Promise<void> {
  await fetch('/api/sanctum/csrf-cookie', { headers: { Accept: 'application/json' } })
}

interface RequestOptions extends Omit<RequestInit, 'body' | 'headers'> {
  /** FormData is sent as is, anything else as JSON. */
  body?: unknown
}

function send(path: string, { body, ...rest }: RequestOptions): Promise<Response> {
  const isForm = body instanceof FormData
  const token = csrfToken()

  return fetch(`/api${path}`, {
    ...rest,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { 'X-XSRF-TOKEN': token } : {}),
    },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  })
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const writes = (options.method ?? 'GET') !== 'GET'

  if (writes && csrfToken() === null) await refreshCsrfToken()

  let response = await send(path, options)

  // The CSRF token rotates with the session; one retry covers a stale tab.
  if (response.status === 419) {
    await refreshCsrfToken()
    response = await send(path, options)
  }

  if (response.status === 401 && !path.startsWith('/auth/')) {
    window.dispatchEvent(new CustomEvent('auth:unauthorized'))
    throw new ApiError(401, 'Your session ended. Sign in again.')
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`
    let errors: Record<string, string[]> | undefined

    try {
      const payload = await response.json()
      message = typeof payload.message === 'string' ? payload.message : message
      errors = payload.errors
    } catch {
      // Non-JSON error body: keep the default message.
    }

    if (response.status === 429) message = 'Too many requests. Wait a minute, then try again.'

    throw new ApiError(response.status, message, errors)
  }

  return (await response.json()) as T
}
