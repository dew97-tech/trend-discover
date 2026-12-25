import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { BooksIcon, CalendarIcon, CircleNotchIcon, MagnifyingGlassIcon } from '@/lib/icons'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Card } from '@/components/ui/card'
import { PostRow } from '@/components/shared/PostRow'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { EmptyState } from '@/components/shared/EmptyState'
import { FilterGroup } from '@/components/shared/FilterGroup'
import { LoadFailed } from '@/components/shared/LoadFailed'
import { PageHeader } from '@/components/shared/PageHeader'
import { Toolbar } from '@/components/shared/Toolbar'
import { CONTENT_FORMATS } from '@/lib/content-formats'
import {
  deletePosts,
  fetchPosts,
  changeStatusOfPosts,
  undoStatusChange,
  updatePostStatus,
  type ContentPost,
} from '../trends/api'
import { BulkBar } from './BulkBar'
import { POST_FILTERS } from '@/lib/post-status'

const TAB_FILTERS: Record<string, string> = {
  active: 'draft,review,ready',
  published: 'published',
  archived: 'archived',
  all: '',
}

/** The server changes at most this many at once. */
const BULK_LIMIT = 100

export function LibraryPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const [posts, setPosts] = useState<ContentPost[] | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const tab = searchParams.get('tab') ?? 'active'
  const [format, setFormat] = useState(() => searchParams.get('format') ?? 'all')
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '')
  const [debounced, setDebounced] = useState(() => searchParams.get('q') ?? '')
  const [pendingDelete, setPendingDelete] = useState<ContentPost[]>([])
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
  const [changing, setChanging] = useState(false)
  const lastPicked = useRef<number | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = useRef(0)
  const reload = useRef<() => void>(() => undefined)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 350)
    return () => clearTimeout(timer)
  }, [search])

  // Keep the filtered view linkable — tabs, style and search live in the URL.
  useEffect(() => {
    const params = new URLSearchParams()
    if (tab !== 'active') params.set('tab', tab)
    if (format !== 'all') params.set('format', format)
    if (debounced) params.set('q', debounced)
    setSearchParams(params, { replace: true })
  }, [tab, format, debounced, setSearchParams])

  function setTab(next: string) {
    const params = new URLSearchParams(searchParams)
    if (next === 'active') params.delete('tab')
    else params.set('tab', next)
    setSearchParams(params, { replace: true })
  }

  const filters = useMemo(
    () => ({
      status: TAB_FILTERS[tab],
      format: format !== 'all' ? format : undefined,
      search: debounced || undefined,
    }),
    [tab, format, debounced],
  )

  const load = useCallback(
    (cursor?: string | null) => {
      const isLoadMore = Boolean(cursor)
      // Only the newest request may update the list.
      const id = ++request.current

      if (isLoadMore) setLoadingMore(true)

      fetchPosts({ ...filters, ...(cursor ? { cursor } : {}) })
        .then((res) => {
          if (id !== request.current) return
          setFailed(false)
          setPosts((prev) => (isLoadMore && prev ? [...prev, ...res.data] : res.data))
          setNextCursor(res.next_cursor ?? null)
        })
        .catch(() => {
          if (id !== request.current) return
          setFailed(true)
          toast.error('Could not load posts.', { id: 'posts-load' })
        })
        .finally(() => setLoadingMore(false))
    },
    [filters],
  )

  useEffect(() => {
    setPosts(null)
    setFailed(false)
    setSelected(new Set())
    lastPicked.current = null
    load()
  }, [load])

  // An Undo toast can outlive the filters it was made under.
  reload.current = () => load()

  const chosen = (posts ?? []).filter((post) => selected.has(post.id))

  /** Shift picks everything between this post and the last one picked. */
  function pick(post: ContentPost, range: boolean) {
    const ids = (posts ?? []).map((item) => item.id)
    const from = lastPicked.current === null ? -1 : ids.indexOf(lastPicked.current)
    const to = ids.indexOf(post.id)
    const span = range && from !== -1 ? ids.slice(Math.min(from, to), Math.max(from, to) + 1) : [post.id]
    const on = !selected.has(post.id)

    setSelected((now) => {
      const next = new Set(now)
      span.forEach((id) => (on ? next.add(id) : next.delete(id)))

      return next
    })
    lastPicked.current = post.id
  }

  async function changeChosen(status: string) {
    setChanging(true)

    try {
      const { changed, message, undo } = await changeStatusOfPosts(chosen.map((post) => post.id), status)
      toast.success(changed === 0 ? 'Those posts already had that status.' : message, {
        duration: 10_000,
        action:
          undo.length > 0
            ? {
                label: 'Undo',
                onClick: () =>
                  undoStatusChange(undo)
                    .then((result) => {
                      toast.success(result.message)
                      reload.current()
                    })
                    .catch((err: Error) => toast.error(err.message || 'Could not undo that.')),
              }
            : undefined,
      })
      setSelected(new Set())
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status change failed.')
    } finally {
      setChanging(false)
    }
  }

  async function changeStatus(postId: number, status: string) {
    try {
      const result = await updatePostStatus(postId, status)
      toast.success(result.message)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status change failed.')
    }
  }

  async function confirmDelete() {
    setDeleting(true)

    try {
      const { message } = await deletePosts(pendingDelete.map((post) => post.id))
      toast.success(message)
      setPendingDelete([])
      setSelected(new Set())
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed.')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1280px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
      <PageHeader
        title="Library"
        description="Every post in one list, newest edit first."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/calendar">
              <CalendarIcon />
              Calendar
            </Link>
          </Button>
        }
      />

      <Toolbar className="justify-between">
        <FilterGroup label="Show posts" value={tab} options={POST_FILTERS} onChange={setTab} />

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div className="relative flex-1 sm:w-64 sm:flex-none">
            <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search posts"
              aria-label="Search posts"
              spellCheck={false}
              className="pl-9"
            />
          </div>
          <Select value={format} onValueChange={setFormat}>
            <SelectTrigger className="w-40 sm:w-44" aria-label="Filter by style">
              <SelectValue placeholder="Style" />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              <SelectItem value="all">All styles</SelectItem>
              {CONTENT_FORMATS.map((f) => (
                <SelectItem key={f.value} value={f.value}>
                  {f.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Toolbar>

      {!posts && failed ? (
        <LoadFailed onRetry={() => load()} />
      ) : !posts ? (
        <Card className="gap-0 divide-y divide-border p-0" aria-busy>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="space-y-2 px-4 py-3.5">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          ))}
        </Card>
      ) : posts.length === 0 ? (
        <EmptyState
          icon={BooksIcon}
          title={debounced || format !== 'all' ? 'No posts match' : 'No posts here yet'}
          description={
            debounced || format !== 'all'
              ? 'Try another word or style.'
              : 'Write a post from a trend and it shows up here.'
          }
          action={
            <Button variant="outline" size="sm" onClick={() => navigate('/trends')}>
              Browse trends
            </Button>
          }
        />
      ) : (
        <>
          <BulkBar
            total={posts.length}
            chosen={chosen.length}
            busy={changing || deleting}
            onAll={(on) => setSelected(new Set(on ? posts.slice(0, BULK_LIMIT).map((post) => post.id) : []))}
            onStatus={(status) => void changeChosen(status)}
            onDelete={() => setPendingDelete(chosen)}
          />

          <Card className="gap-0 divide-y divide-border overflow-hidden p-0">
            {posts.map((post) => (
              <PostRow
                key={post.id}
                post={post}
                showTrend
                onStatusChange={(p, status) => void changeStatus(p.id, status)}
                onDelete={(p) => setPendingDelete([p])}
                selected={selected.has(post.id)}
                onSelect={pick}
              />
            ))}
          </Card>

          {nextCursor ? (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => load(nextCursor)} disabled={loadingMore}>
                {loadingMore ? <CircleNotchIcon className="size-4 animate-spin" /> : null}
                Load more
              </Button>
            </div>
          ) : null}
        </>
      )}

      <ConfirmDialog
        open={pendingDelete.length > 0}
        onOpenChange={(open) => !open && setPendingDelete([])}
        title={pendingDelete.length > 1 ? `Delete ${pendingDelete.length} posts?` : 'Delete this post?'}
        description={
          <>
            <strong>
              {pendingDelete.length > 1
                ? 'All of them'
                : (pendingDelete[0]?.hook ?? pendingDelete[0]?.title ?? 'This post').slice(0, 80)}
            </strong>{' '}
            will be permanently removed, including version history and attached images. This cannot be
            undone.
          </>
        }
        confirmLabel={pendingDelete.length > 1 ? 'Delete posts' : 'Delete post'}
        onConfirm={() => void confirmDelete()}
        loading={deleting}
      />
    </div>
  )
}
