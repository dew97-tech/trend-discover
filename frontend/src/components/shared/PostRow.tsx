import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { StatusBadge } from '@/components/shared/StatusBadge'
import type { ContentPost } from '@/features/trends/api'
import { contentFormatLabel } from '@/lib/content-formats'
import { CheckCircleIcon, DotsThreeIcon, TrashIcon } from '@/lib/icons'
import { postStatusActions } from '@/lib/post-status'
import { cn } from '@/lib/utils'

interface Props {
  post: ContentPost
  /** Show which trend the post came from (Library only; Studio groups by trend). */
  showTrend?: boolean
  onStatusChange: (post: ContentPost, status: string) => void
  onDelete: (post: ContentPost) => void
  /** Shows a checkbox. `range` is true when Shift was held. */
  selected?: boolean
  onSelect?: (post: ContentPost, range: boolean) => void
}

/** One post in a list. The text opens it; the menu holds everything else. */
export function PostRow({ post, showTrend = false, onStatusChange, onDelete, selected = false, onSelect }: Props) {
  const navigate = useNavigate()
  const waiting = post.status === 'ready' || post.status === 'review'
  const edited = post.published_at ?? post.updated_at ?? post.generated_at

  const origin = post.trend?.origin === 'manual' ? 'From your idea' : `From ${post.trend?.title}`
  const title = (post.hook || post.title || 'Untitled post').trim()

  return (
    <div
      className={cn(
        'flex items-center gap-3 pr-3 transition-colors duration-150 hover:bg-surface-muted',
        selected && 'bg-signal-soft hover:bg-signal-soft',
      )}
    >
      {onSelect ? (
        <label className="-mr-3 flex h-11 w-11 shrink-0 items-center justify-center">
          <input
            type="checkbox"
            aria-label={`Select ${title}`}
            checked={selected}
            // A click event carries the Shift key; a change event does not.
            onClick={(event) => onSelect(post, event.shiftKey)}
            onChange={() => undefined}
            className="size-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
          />
        </label>
      ) : null}
      <button
        type="button"
        onClick={() => navigate(`/studio/${post.id}`)}
        className="flex min-w-0 flex-1 items-center gap-4 py-3 pl-4 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
      >
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm leading-snug font-medium sm:line-clamp-1">
            {title}
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
            {contentFormatLabel(post.format)}, {post.tone}
            {post.angle ? `, ${post.angle}` : ''}
            {showTrend && post.trend ? `. ${origin}` : ''}
          </span>
        </span>
        {edited ? (
          <span className="hidden w-24 shrink-0 text-right text-xs text-muted-foreground md:block">
            {post.published_at ? 'Posted ' : ''}
            {new Date(edited).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
          </span>
        ) : null}
        <span
          className="hidden w-20 shrink-0 text-right text-xs text-muted-foreground sm:block"
          title="Quality score out of 100"
        >
          Quality{' '}
          <span className="text-sm font-semibold text-foreground">
            {post.quality_score !== null ? Math.round(post.quality_score) : '–'}
          </span>
        </span>
      </button>

      <span className="flex shrink-0 justify-end sm:w-28">
        <StatusBadge status={post.status} />
      </span>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Post actions">
            <DotsThreeIcon className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {waiting ? (
            <>
              <DropdownMenuItem onClick={() => onStatusChange(post, 'published')}>
                <CheckCircleIcon className="size-4" />
                Mark as posted
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          ) : null}
          {postStatusActions(post.status)
            .filter((action) => !waiting || action.status !== 'published')
            .map((action) => (
              <DropdownMenuItem key={action.status} onClick={() => onStatusChange(post, action.status)}>
                {action.label}
              </DropdownMenuItem>
            ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => onDelete(post)}>
            <TrashIcon className="size-4" />
            Delete post
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
