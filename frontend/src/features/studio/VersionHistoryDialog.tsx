import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { CircleNotchIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { fetchVersions, restoreVersion, type ContentPost, type PostVersion } from '../trends/api'

interface Props {
  postId: number
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Saves pending edits first, so restoring can never lose them. */
  beforeRestore: () => Promise<boolean>
  onRestored: (post: ContentPost) => void
}

function author(version: PostVersion): string {
  if (version.restored_from) return `Restored from version ${version.restored_from}`

  return version.created_by === 'ai' ? 'Written by AI' : 'Saved by you'
}

export function VersionHistoryDialog({ postId, open, onOpenChange, beforeRestore, onRestored }: Props) {
  const [versions, setVersions] = useState<PostVersion[] | null>(null)
  const [chosenId, setChosenId] = useState<number | null>(null)
  const [restoring, setRestoring] = useState(false)

  useEffect(() => {
    if (!open) return

    let current = true
    setVersions(null)
    fetchVersions(postId)
      .then((list) => {
        if (!current) return
        setVersions(list)
        // Start on the one before the current text: that is what people look for.
        setChosenId((list[1] ?? list[0])?.id ?? null)
      })
      .catch(() => {
        if (!current) return
        toast.error('Could not load the versions.')
        onOpenChange(false)
      })

    return () => {
      current = false
    }
  }, [open, postId, onOpenChange])

  const chosen = versions?.find((version) => version.id === chosenId) ?? null
  const isCurrent = chosen !== null && chosen.id === versions?.[0]?.id

  async function restore() {
    if (!chosen) return
    setRestoring(true)

    try {
      if (!(await beforeRestore())) return
      const { data, message } = await restoreVersion(postId, chosen.id)
      onRestored(data)
      toast.success(message)
      onOpenChange(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not restore that version.')
    } finally {
      setRestoring(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Versions</DialogTitle>
          <DialogDescription>
            Every save is kept. Restoring adds a new version, so you can always go back.
          </DialogDescription>
        </DialogHeader>

        {versions === null ? (
          <Skeleton className="h-72" />
        ) : (
          <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto sm:grid-cols-[13rem_minmax(0,1fr)] sm:overflow-hidden">
            <ul className="space-y-1 max-sm:max-h-40 max-sm:overflow-y-auto sm:overflow-y-auto" aria-label="Saved versions">
              {versions.map((version, index) => (
                <li key={version.id}>
                  <button
                    type="button"
                    aria-pressed={version.id === chosenId}
                    onClick={() => setChosenId(version.id)}
                    className={cn(
                      'w-full rounded-md px-3 py-2 text-left transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
                      version.id === chosenId ? 'bg-signal-soft' : 'hover:bg-surface-muted',
                    )}
                  >
                    <span className="block text-sm font-medium">
                      Version {version.version}
                      {index === 0 ? ' (current)' : ''}
                    </span>
                    <span className="block text-xs text-foreground/75">
                      {author(version)}
                      {version.created_at
                        ? `, ${new Date(version.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`
                        : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            <div
              tabIndex={0}
              role="region"
              aria-label="Text of the chosen version"
              className="min-h-48 overflow-y-auto rounded-md border border-border p-4 text-sm leading-relaxed whitespace-pre-line focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {chosen?.hook ? <p className="mb-3 font-semibold">{chosen.hook}</p> : null}
              {chosen?.body}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button onClick={() => void restore()} disabled={!chosen || isCurrent || restoring}>
            {restoring ? <CircleNotchIcon className="size-4 animate-spin" /> : null}
            {isCurrent ? 'This is the current text' : `Restore version ${chosen?.version ?? ''}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
