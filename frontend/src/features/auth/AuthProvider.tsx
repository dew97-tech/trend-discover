import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { api, ApiError, type AuthUser } from '@/lib/api'
import { clearAllDrafts } from '@/lib/drafts'

interface AuthContextValue {
  user: AuthUser | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  register: (name: string, email: string, password: string, passwordConfirmation: string) => Promise<void>
  logout: () => Promise<void>
}

const EXPIRY_WARNING_MS = 10 * 60 * 1000

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [expiresAt, setExpiresAt] = useState<number | null>(null)

  const start = useCallback((nextUser: AuthUser, expiry: string) => {
    setUser(nextUser)
    setExpiresAt(new Date(expiry).getTime())
  }, [])

  useEffect(() => {
    api<{ data: AuthUser; expires_at: string }>('/auth/me')
      .then((res) => start(res.data, res.expires_at))
      .catch(() => setUser(null))
      .finally(() => setLoading(false))
  }, [start])

  const login = useCallback(async (email: string, password: string) => {
    const result = await api<{ user: AuthUser; expires_at: string }>('/auth/login', {
      method: 'POST',
      body: { email, password },
    })
    start(result.user, result.expires_at)
  }, [start])

  const register = useCallback(
    async (name: string, email: string, password: string, passwordConfirmation: string) => {
      const result = await api<{ user: AuthUser; expires_at: string }>('/auth/register', {
        method: 'POST',
        body: { name, email, password, password_confirmation: passwordConfirmation },
      })
      start(result.user, result.expires_at)
    },
    [start],
  )

  // The cookie is HttpOnly, so only the server can end the session. A failure
  // is thrown to the caller instead of pretending the user is signed out.
  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch (err) {
      // 401 means the session already ended, which is what was asked for.
      if (err instanceof ApiError && err.status === 401) {
        clearAllDrafts()
        setUser(null)
        return
      }
      toast.error('Could not sign out. Check your connection and try again.')
      throw err
    }
    clearAllDrafts()
    setUser(null)
  }, [])

  useEffect(() => {
    function handleUnauthorized() {
      setUser((current) => {
        if (current) {
          toast.error('Your session ended. Sign in to continue; unsaved edits are kept.', {
            id: 'session-ended',
          })
        }
        return null
      })
    }

    window.addEventListener('auth:unauthorized', handleUnauthorized)

    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized)
  }, [])

  // Sessions end 60 minutes after sign-in. Warn at 10 minutes, then sign out
  // here too so the page never shows data the server would refuse.
  useEffect(() => {
    if (!user || expiresAt === null) return

    const remaining = expiresAt - Date.now()
    const warning = setTimeout(
      () =>
        toast.warning(`Your session ends in ${Math.max(1, Math.round((expiresAt - Date.now()) / 60_000))} minutes.`, {
          id: 'session-expiry',
          description: 'Unsaved edits are kept on this device.',
          duration: 15_000,
          action: { label: 'Sign in again', onClick: () => setUser(null) },
        }),
      Math.max(0, remaining - EXPIRY_WARNING_MS),
    )
    const end = setTimeout(
      () => window.dispatchEvent(new CustomEvent('auth:unauthorized')),
      Math.max(0, remaining),
    )

    return () => {
      clearTimeout(warning)
      clearTimeout(end)
    }
  }, [user, expiresAt])

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, login, register, logout }),
    [user, loading, login, register, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within AuthProvider')
  return context
}
