import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

/** null while unknown. The server enforces this; the UI only avoids dead ends. */
export function useRegistrationOpen(): boolean | null {
  const [open, setOpen] = useState<boolean | null>(null)

  useEffect(() => {
    api<{ open: boolean }>('/auth/registration')
      .then((res) => setOpen(res.open))
      .catch(() => null)
  }, [])

  return open
}
