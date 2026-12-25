import { useSyncExternalStore } from 'react'

/** Matches Tailwind's lg breakpoint, where side panels dock beside content. */
export const DESKTOP = '(min-width: 1024px)'

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', notify)

      return () => list.removeEventListener('change', notify)
    },
    () => window.matchMedia(query).matches,
  )
}
