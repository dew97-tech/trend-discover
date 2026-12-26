import { Link } from 'react-router-dom'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { BellIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import type { Notice } from './api'

interface Props {
  notices: Notice[]
  unread: number
  onOpen: () => void
  className?: string
}

export function NotificationBell({ notices, unread, onOpen, className }: Props) {
  return (
    <DropdownMenu modal={false} onOpenChange={(open) => open && onOpen()}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={unread > 0 ? `Notifications, ${unread} new` : 'Notifications'}
          className={cn(
            'relative flex items-center justify-center rounded-md transition-colors duration-150 hover:bg-rail-hover focus-visible:ring-2 focus-visible:ring-highlight focus-visible:outline-none',
            className,
          )}
        >
          <BellIcon className="size-5" />
          {unread > 0 ? (
            <span
              aria-hidden
              className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rail-foreground px-1 text-xs leading-none font-bold text-rail"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          ) : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" collisionPadding={12} className="flex max-h-[70dvh] w-80 flex-col">
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {notices.length === 0 ? (
          <p className="px-2 py-4 text-sm text-muted-foreground">
            Nothing yet. This tells you when a post is ready or could not be written.
          </p>
        ) : (
          <div className="min-h-0 overflow-y-auto overscroll-contain">
            {notices.map((notice) => (
              <DropdownMenuItem key={notice.id} asChild>
                <Link to={notice.path ?? '/'} className="flex items-start gap-2.5 py-2">
                  <span
                    className={cn('mt-1.5 size-2 shrink-0 rounded-full', notice.read ? 'bg-transparent' : 'bg-signal')}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">
                      {notice.title}
                      {notice.read ? '' : <span className="sr-only"> (new)</span>}
                    </span>
                    {notice.body ? (
                      <span className="line-clamp-3 text-xs whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]">
                        {notice.body}
                      </span>
                    ) : null}
                    {notice.created_at ? (
                      <time dateTime={notice.created_at} className="block text-xs text-muted-foreground">
                        {new Date(notice.created_at).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </time>
                    ) : null}
                  </span>
                </Link>
              </DropdownMenuItem>
            ))}
          </div>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/settings#notifications">Choose where to be told</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
