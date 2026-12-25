import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { XIcon } from '@/lib/icons'

export const MAX_TAGS = 8

interface Props {
  tags: string[]
  onChange: (tags: string[]) => void
  emptyText: string
  /** Extra button beside Add. */
  action?: ReactNode
}

/** Hashtags as removable chips. Accepts several at once, separated by spaces or commas. */
export function TagInput({ tags, onChange, emptyText, action }: Props) {
  const [draft, setDraft] = useState('')

  function add() {
    const next = [...tags]

    for (const part of draft.split(/[\s,]+/)) {
      const tag = part.replace(/[^A-Za-z0-9]/g, '')
      if (tag === '' || next.some((t) => t.toLowerCase() === tag.toLowerCase())) continue
      if (next.length >= MAX_TAGS) {
        toast.error(`A post can have up to ${MAX_TAGS} hashtags.`)
        break
      }
      next.push(tag)
    }

    setDraft('')
    if (next.length !== tags.length) onChange(next)
  }

  return (
    <div className="space-y-2">
      {tags.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <li
              key={tag}
              className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface-muted py-0.5 pr-1 pl-2 text-sm"
            >
              #{tag}
              <button
                type="button"
                aria-label={`Remove #${tag}`}
                className="rounded-sm p-0.5 text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                onClick={() => onChange(tags.filter((t) => t !== tag))}
              >
                <XIcon className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{emptyText}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
          placeholder="Add a tag and press Enter"
          aria-label="Add a hashtag"
          spellCheck={false}
          className="h-8 min-w-40 flex-1"
        />
        <Button type="button" variant="outline" size="sm" onClick={add} disabled={draft.trim() === ''}>
          Add
        </Button>
        {action}
      </div>
    </div>
  )
}
