import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchNotices, markNoticesRead, type Notice } from './api'
import { announce, desktopEnabled } from './desktop'

const CHECK_MS = 30_000

export function useNotices() {
  // Changes on every page change, which must not restart the timer below.
  const navigate = useRef(useNavigate())
  const [notices, setNotices] = useState<Notice[]>([])
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    const check = () => {
      // Pop-ups matter most while another window is in front.
      if (document.hidden && !desktopEnabled()) return
      fetchNotices()
        .then(({ data, unread: count }) => {
          setNotices(data)
          setUnread(count)
          announce(data, (path) => navigate.current(path))
        })
        .catch(() => null)
    }

    check()
    const timer = setInterval(check, CHECK_MS)
    document.addEventListener('visibilitychange', check)

    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])

  /** Called when the list opens. Rows keep their "new" mark until the next check. */
  const markRead = useCallback(() => {
    if (unread === 0 || notices.length === 0) return
    markNoticesRead(notices[0].id)
      .then(({ unread: left }) => setUnread(left))
      .catch(() => null)
  }, [notices, unread])

  return { notices, unread, markRead }
}
