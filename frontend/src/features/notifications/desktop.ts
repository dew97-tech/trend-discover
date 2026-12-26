import type { Notice } from './api'

/** Pop-ups from the browser. A choice per device, so it is kept locally. */
const ENABLED = 'td_desktop_notices'
const LAST_SEEN = 'td_last_notice'

export function desktopSupported(): boolean {
  return 'Notification' in window
}

export function desktopEnabled(): boolean {
  return (
    desktopSupported() && Notification.permission === 'granted' && localStorage.getItem(ENABLED) === '1'
  )
}

/** Asks the browser the first time. Returns whether pop-ups are now on. */
export async function enableDesktop(): Promise<boolean> {
  if (!desktopSupported()) return false
  if ((await Notification.requestPermission()) !== 'granted') return false
  localStorage.setItem(ENABLED, '1')

  return true
}

export function disableDesktop(): void {
  localStorage.removeItem(ENABLED)
}

/** Shows notices this browser has not seen. The first visit only remembers where to start. */
export function announce(notices: Notice[], open: (path: string) => void): void {
  const newest = Math.max(0, ...notices.map((notice) => notice.id))
  const saved = localStorage.getItem(LAST_SEEN)
  localStorage.setItem(LAST_SEEN, String(newest))

  if (saved === null || !desktopEnabled()) return

  for (const notice of notices.filter((item) => item.id > Number(saved) && !item.read)) {
    try {
      // The tag makes a second open tab replace the pop-up instead of repeating it.
      const popup = new Notification(notice.title, { body: notice.body ?? undefined, tag: `td-${notice.id}` })
      popup.onclick = () => {
        window.focus()
        if (notice.path) open(notice.path)
        popup.close()
      }
    } catch {
      // Android only allows these from a service worker. The list still shows them.
    }
  }
}
