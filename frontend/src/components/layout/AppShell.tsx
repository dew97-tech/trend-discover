import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useTheme } from 'next-themes'
import { toast } from 'sonner'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAuth } from '@/features/auth/AuthProvider'
import { NotificationBell } from '@/features/notifications/NotificationBell'
import { useNotices } from '@/features/notifications/use-notices'
import {
  BooksIcon,
  CalendarIcon,
  CaretUpIcon,
  CrosshairIcon,
  DesktopIcon,
  GearSixIcon,
  MagnifyingGlassIcon,
  MoonIcon,
  NotePencilIcon,
  PulseIcon,
  SignOutIcon,
  SquaresFourIcon,
  SunIcon,
  type Icon,
} from '@/lib/icons'
import { cn } from '@/lib/utils'
import { BrandMark } from './BrandMark'
import { CommandPalette } from './CommandPalette'
import { SystemStatusBanner } from './SystemStatusBanner'

interface NavItem {
  to: string
  label: string
  icon: Icon
  end?: boolean
}

const CALENDAR: NavItem = { to: '/calendar', label: 'Calendar', icon: CalendarIcon }

/** The five bottom tabs on phones. The rail adds Calendar after Library. */
const PRIMARY: NavItem[] = [
  { to: '/', label: 'Overview', icon: SquaresFourIcon, end: true },
  { to: '/trends', label: 'Trends', icon: CrosshairIcon },
  { to: '/studio', label: 'Studio', icon: NotePencilIcon },
  { to: '/library', label: 'Library', icon: BooksIcon },
  { to: '/jobs', label: 'Automation', icon: PulseIcon },
]

const RAIL: NavItem[] = [...PRIMARY.slice(0, 4), CALENDAR, ...PRIMARY.slice(4)]

const SETTINGS: NavItem = { to: '/settings', label: 'Settings', icon: GearSixIcon }

const RAIL_FOCUS = 'focus-visible:ring-2 focus-visible:ring-highlight focus-visible:outline-none'

function RailLink({ to, label, icon: NavIcon, end }: NavItem) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          'flex h-9 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors duration-150',
          RAIL_FOCUS,
          isActive
            ? 'bg-highlight text-highlight-foreground'
            : 'text-rail-foreground hover:bg-rail-hover',
        )
      }
    >
      <NavIcon className="size-[18px] shrink-0" />
      {label}
    </NavLink>
  )
}

function AccountMenu({ onSignOut, children }: { onSignOut: () => void; children: React.ReactNode }) {
  const { user } = useAuth()
  const { theme = 'system', setTheme } = useTheme()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate text-sm font-medium">{user?.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{user?.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="lg:hidden">
          <Link to="/calendar">
            <CalendarIcon className="size-4" /> Calendar
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="lg:hidden">
          <Link to="/settings">
            <GearSixIcon className="size-4" /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme} aria-label="Light or dark">
          <DropdownMenuRadioItem value="light">
            <SunIcon className="size-4" /> Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <MoonIcon className="size-4" /> Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <DesktopIcon className="size-4" /> Match system
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onSignOut}>
          <SignOutIcon className="size-4" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AppShell() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const { notices, unread, markRead } = useNotices()
  const initials = user?.name.slice(0, 2).toUpperCase()

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  function handleLogout() {
    logout()
      .then(() => {
        toast.info('Signed out.')
        navigate('/login')
      })
      .catch(() => null)
  }

  return (
    <div className="min-h-svh lg:grid lg:grid-cols-[224px_minmax(0,1fr)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-toast)] focus:rounded-md focus:bg-highlight focus:px-3 focus:py-2 focus:text-sm focus:text-highlight-foreground"
      >
        Skip to content
      </a>

      {/* Desktop rail */}
      <aside className="sticky top-0 hidden h-svh flex-col bg-rail text-rail-foreground lg:flex">
        <div className="m-3 flex items-center justify-between">
          <Link to="/" className={cn('flex items-center gap-2.5 rounded-md p-1.5', RAIL_FOCUS)}>
            <BrandMark />
            <span className="font-bold tracking-tight">Trend Discover</span>
          </Link>
          <NotificationBell notices={notices} unread={unread} onOpen={markRead} className="size-8" />
        </div>

        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className={cn(
            'mx-3 mb-4 flex h-9 items-center gap-3 rounded-md border border-rail-border px-3 text-sm text-rail-muted transition-colors duration-150 hover:bg-rail-hover hover:text-rail-foreground',
            RAIL_FOCUS,
          )}
        >
          <MagnifyingGlassIcon className="size-4" />
          Search
          <kbd className="ml-auto text-xs">⌘K</kbd>
        </button>

        <nav className="flex-1 space-y-1 px-3" aria-label="Primary">
          {RAIL.map((item) => (
            <RailLink key={item.to} {...item} />
          ))}
        </nav>

        <div className="space-y-1 border-t border-rail-border p-3">
          <RailLink {...SETTINGS} />
          <AccountMenu onSignOut={handleLogout}>
            <button
              type="button"
              className={cn(
                'flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors duration-150 hover:bg-rail-hover',
                RAIL_FOCUS,
              )}
            >
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-rail-hover text-xs font-semibold">
                {initials}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm">{user?.name}</span>
              <CaretUpIcon className="size-4 shrink-0 text-rail-muted" />
            </button>
          </AccountMenu>
        </div>
      </aside>

      {/* Mobile bar */}
      <header className="sticky top-0 z-[var(--z-sticky)] flex h-14 items-center gap-1 bg-rail px-4 text-rail-foreground lg:hidden">
        <Link to="/" className={cn('flex items-center gap-2.5 rounded-md', RAIL_FOCUS)}>
          <BrandMark />
          <span className="font-bold tracking-tight">Trend Discover</span>
        </Link>
        <button
          type="button"
          aria-label="Search"
          onClick={() => setPaletteOpen(true)}
          className={cn('ml-auto flex size-11 items-center justify-center rounded-md', RAIL_FOCUS)}
        >
          <MagnifyingGlassIcon className="size-5" />
        </button>
        <NotificationBell notices={notices} unread={unread} onOpen={markRead} className="size-11" />
        <AccountMenu onSignOut={handleLogout}>
          <button
            type="button"
            aria-label={`${initials}, account and settings`}
            className={cn('-mr-2 flex size-11 items-center justify-center rounded-md', RAIL_FOCUS)}
          >
            <span className="flex size-8 items-center justify-center rounded-full bg-rail-hover text-xs font-semibold">
              {initials}
            </span>
          </button>
        </AccountMenu>
      </header>

      <main id="main-content" tabIndex={-1} className="min-w-0 pb-20 outline-none lg:pb-0">
        <SystemStatusBanner />
        <Outlet />
      </main>

      {/* Mobile tabs */}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-[var(--z-sticky)] grid grid-cols-5 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {PRIMARY.map(({ to, label, icon: NavIcon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                'group flex h-16 flex-col items-center justify-center gap-0.5 text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
                isActive ? 'text-foreground' : 'text-muted-foreground',
              )
            }
          >
            <span className="flex h-7 w-12 items-center justify-center rounded-full group-aria-[current=page]:bg-highlight group-aria-[current=page]:text-highlight-foreground">
              <NavIcon className="size-5" />
            </span>
            {label}
          </NavLink>
        ))}
      </nav>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  )
}
