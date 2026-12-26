import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { EmptyState } from '@/components/shared/EmptyState'
import { Field } from '@/components/shared/Field'
import { LoadFailed } from '@/components/shared/LoadFailed'
import { api } from '@/lib/api'
import { CaretRightIcon, CircleNotchIcon, WarningIcon, XIcon } from '@/lib/icons'
import { fetchSources, followFeed, unfollowFeed, type Feed, type SourceRow } from './api'

const NAMES: Record<string, string> = {
  'hacker-news': 'Hacker News',
  github: 'GitHub',
  lobsters: 'Lobsters',
  'dev-to': 'DEV Community',
  'engineering-rss': 'Blogs',
  youtube: 'YouTube channels',
}

/** Where stories come from: switch sources off, follow or unfollow feeds. */
export function SourcesCard() {
  const [sources, setSources] = useState<SourceRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [url, setUrl] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [following, setFollowing] = useState(false)

  function load() {
    setFailed(false)
    fetchSources().then(setSources).catch(() => setFailed(true))
  }

  useEffect(load, [])

  function keep(updated: SourceRow) {
    setSources((now) => {
      if (!now) return now

      return now.some((source) => source.id === updated.id)
        ? now.map((source) => (source.id === updated.id ? updated : source))
        : [...now, updated]
    })
  }

  function toggle(source: SourceRow) {
    const on = !source.is_enabled
    api(`/sources/${source.id}`, { method: 'PATCH', body: { is_enabled: on } })
      .then(() => {
        keep({ ...source, is_enabled: on })
        toast.success(`${NAMES[source.name] ?? source.name} turned ${on ? 'on' : 'off'}.`)
      })
      .catch(() => toast.error('Could not change that source.'))
  }

  function follow(event: React.FormEvent) {
    event.preventDefault()
    setFollowing(true)
    setProblem(null)
    followFeed(url.trim())
      .then(({ message, data }) => {
        keep(data)
        setUrl('')
        toast.success(message)
      })
      .catch((err: Error) => setProblem(err.message || 'Could not follow that address.'))
      .finally(() => setFollowing(false))
  }

  function unfollow(source: SourceRow, feed: Feed) {
    unfollowFeed(source.id, feed.url)
      .then(({ message, data }) => {
        keep(data)
        toast.success(message, {
          action: {
            label: 'Undo',
            onClick: () =>
              followFeed(feed.url, feed.name)
                .then((result) => {
                  keep(result.data)
                  toast.success(`Following ${feed.name} again.`)
                })
                .catch((err: Error) => toast.error(err.message || 'Could not add it back.')),
          },
        })
      })
      .catch((err: Error) => toast.error(err.message || 'Could not remove the feed.'))
  }

  return (
    <Card id="sources" className="scroll-mt-20 gap-5 p-5 lg:scroll-mt-8">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Sources</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Checked every day for new stories. Switching one off keeps what was already collected.
        </p>
      </div>

      <form onSubmit={follow}>
        <Field
          label="Follow a blog or YouTube channel"
          htmlFor="feed-url"
          hint={
            problem ? (
              <span role="alert" className="text-danger">
                {problem}
              </span>
            ) : (
              'Paste the address of the site or channel. Its feed is found for you.'
            )
          }
        >
          <div className="flex gap-2">
            <Input
              id="feed-url"
              inputMode="url"
              spellCheck={false}
              placeholder="martinfowler.com or youtube.com/@channel"
              value={url}
              aria-invalid={problem !== null}
              onChange={(event) => setUrl(event.target.value)}
            />
            <Button type="submit" variant="outline" disabled={following || url.trim() === ''}>
              {following ? <CircleNotchIcon className="animate-spin" /> : null}
              Follow
            </Button>
          </div>
        </Field>
      </form>

      {failed ? (
        <LoadFailed onRetry={load} />
      ) : !sources ? (
        <Skeleton className="h-48" />
      ) : sources.length === 0 ? (
        <EmptyState title="No sources yet" description="Follow a blog above to start." />
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {sources.map((source) => (
            <SourceItem key={source.id} source={source} onToggle={toggle} onUnfollow={unfollow} />
          ))}
        </ul>
      )}
    </Card>
  )
}

function SourceItem({
  source,
  onToggle,
  onUnfollow,
}: {
  source: SourceRow
  onToggle: (source: SourceRow) => void
  onUnfollow: (source: SourceRow, feed: Feed) => void
}) {
  const label = NAMES[source.name] ?? source.name
  const broken = source.feeds?.filter((feed) => feed.problem).length ?? 0

  return (
    <li className="py-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium">{label}</p>
          <p className="text-xs text-muted-foreground">
            {source.items_count.toLocaleString()} {source.items_count === 1 ? 'story' : 'stories'} collected
          </p>
        </div>
        <Switch
          checked={source.is_enabled}
          aria-label={`Collect from ${label}`}
          onCheckedChange={() => onToggle(source)}
        />
      </div>

      {source.feeds ? (
        <details className="group mt-2" open={broken > 0 || undefined}>
          <summary className="inline-flex items-center gap-1 rounded-sm text-sm font-medium text-signal focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
            <CaretRightIcon className="size-3.5 transition-transform duration-150 group-open:rotate-90" />
            {source.feeds.length} followed
            {broken > 0 ? <span className="text-warning">, {broken} not working</span> : null}
          </summary>
          <ul className="mt-2 space-y-0.5">
            {source.feeds.map((feed) => (
              <li key={feed.url} className="flex items-center gap-2 rounded-md py-1 pl-4 hover:bg-surface-muted">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{feed.name}</p>
                  {feed.problem ? (
                    <p className="flex items-start gap-1 text-xs text-warning">
                      <WarningIcon className="mt-0.5 size-3 shrink-0" />
                      {feed.problem}
                    </p>
                  ) : null}
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Stop following ${feed.name}`}
                  onClick={() => onUnfollow(source, feed)}
                >
                  <XIcon className="size-4 text-muted-foreground" />
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  )
}
