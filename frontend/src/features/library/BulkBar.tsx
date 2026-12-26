import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { CaretDownIcon, TrashIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

interface Props {
  total: number
  chosen: number
  busy: boolean
  onAll: (on: boolean) => void
  onStatus: (status: string) => void
  onDelete: () => void
}

const STATUSES = [
  { status: 'published', label: 'Mark as posted' },
  { status: 'ready', label: 'Mark ready' },
  { status: 'review', label: 'Mark for review' },
]

/** Always there, so picking a post never moves the list. */
export function BulkBar({ total, chosen, busy, onAll, onStatus, onDelete }: Props) {
  const box = useRef<HTMLInputElement>(null)
  const some = chosen > 0 && chosen < total

  useEffect(() => {
    if (box.current) box.current.indeterminate = some
  }, [some])

  return (
    <div
      className={cn(
        'mb-3 flex h-11 items-center gap-2 rounded-lg pr-2 max-lg:top-14 lg:top-2',
        chosen > 0 && 'sticky z-[var(--z-sticky)] border border-border bg-popover shadow-overlay',
        chosen === 0 && 'border border-transparent',
      )}
    >
      <label className="flex h-11 items-center gap-3 pr-1 pl-3.5 text-sm whitespace-nowrap">
        <input
          ref={box}
          type="checkbox"
          checked={chosen > 0 && !some}
          onChange={() => onAll(chosen === 0)}
          className="size-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
        />
        <span aria-live="polite" className={chosen > 0 ? 'font-medium' : 'text-muted-foreground'}>
          {chosen > 0 ? `${chosen} selected` : `Select all ${total}`}
        </span>
      </label>

      {chosen > 0 ? (
        <div className="ml-auto flex items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" disabled={busy}>
                Set status
                <CaretDownIcon className="max-sm:hidden" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {STATUSES.map((option) => (
                <DropdownMenuItem key={option.status} onClick={() => onStatus(option.status)}>
                  {option.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => onStatus('archived')}>
            Archive
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            aria-label={`Delete ${chosen} selected`}
            onClick={onDelete}
            className="text-danger hover:text-danger"
          >
            <TrashIcon />
            <span className="max-sm:hidden">Delete</span>
          </Button>
        </div>
      ) : null}
    </div>
  )
}
