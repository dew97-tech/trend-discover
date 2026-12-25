import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { CopyIcon, WarningIcon, XIcon } from '@/lib/icons'

interface Status {
  scheduler: { running: boolean }
  worker: { running: boolean }
  waiting_jobs: number
}

const CHECK_MS = 30_000

/**
 * Says so when posts cannot be written because a background program is not
 * running. Otherwise the app looks fine and nothing ever arrives.
 */
export function SystemStatusBanner() {
  const [status, setStatus] = useState<Status | null>(null)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    const check = () => {
      if (document.hidden) return
      api<Status>('/system/status')
        .then(setStatus)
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

  if (!status || hidden || (status.scheduler.running && status.worker.running)) return null

  const both = !status.scheduler.running && !status.worker.running
  const command = both ? 'php artisan dev' : status.worker.running ? 'php artisan schedule:work' : 'php artisan queue:work'
  const problem = both
    ? 'Nothing is being fetched or written, because the scheduler and queue worker are not running.'
    : status.worker.running
      ? 'Schedules will not start, because the scheduler is not running.'
      : `Nothing is being written, because the queue worker is not running.${
          status.waiting_jobs > 0
            ? ` ${status.waiting_jobs} ${status.waiting_jobs === 1 ? 'job is' : 'jobs are'} waiting.`
            : ''
        }`

  function copy() {
    navigator.clipboard
      .writeText(command)
      .then(() => toast.success('Command copied.'))
      .catch(() => toast.error('The browser blocked the clipboard.'))
  }

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-warning-soft py-2 pr-2 pl-4 text-sm text-warning sm:pl-8"
    >
      <WarningIcon className="size-4 shrink-0" />
      <p className="min-w-0 flex-1 basis-64">
        {problem} In the <code className="text-xs">backend</code> folder, run{' '}
        <button
          type="button"
          onClick={copy}
          aria-label={`Copy ${command}`}
          className="inline-flex items-center gap-1 rounded-sm font-medium underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <code className="text-xs">{command}</code>
          <CopyIcon className="size-3.5" />
        </button>
      </p>
      <button
        type="button"
        aria-label="Hide until the page is reloaded"
        onClick={() => setHidden(true)}
        className="flex size-8 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <XIcon className="size-4" />
      </button>
    </div>
  )
}
