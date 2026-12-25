import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowsClockwiseIcon,
  CircleNotchIcon,
  DotsThreeIcon,
  MagnifyingGlassIcon,
  NotePencilIcon,
  SparkleIcon,
  TrashIcon,
} from '@/lib/icons'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { EmptyState } from '@/components/shared/EmptyState'
import { FilterGroup } from '@/components/shared/FilterGroup'
import { LoadFailed } from '@/components/shared/LoadFailed'
import { PageHeader } from '@/components/shared/PageHeader'
import { PostRow } from '@/components/shared/PostRow'
import { ScorePill } from '@/components/shared/ScorePill'
import { Toolbar } from '@/components/shared/Toolbar'
import {
  clearPendingGeneration,
  deletePost,
  deleteTrendPosts,
  fetchGroupedPosts,
  generationLanded,
  getPendingGenerations,
  updatePostStatus,
  type ContentPost,
  type PostGroup,
} from '../trends/api'
import { IdeaDialog } from '../ideas/IdeaDialog'
import { FormatPickerDialog } from '../trends/FormatPickerDialog'
import { POST_FILTERS } from '@/lib/post-status'

const TAB_STATUS: Record<string, string> = {
  active: 'draft,review,ready',
  published: 'published',
  archived: 'archived',
  all: '',
}

interface PendingDelete {
  type: 'post' | 'group'
  id: number
  title: string
}

export function PostStudioPage() {
  const [searchParams, setSearchParams] = useSearchParams()

  const [groups, setGroups] = useState<PostGroup[] | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const tab = searchParams.get('tab') ?? 'active'
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '')
  const [debounced, setDebounced] = useState(() => searchParams.get('q') ?? '')
  const [ideaOpen, setIdeaOpen] = useState(false)
  const [pickerTrendId, setPickerTrendId] = useState<number | null>(null)
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = useRef(0)
  const extended = useRef(false)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 350)
    return () => clearTimeout(timer)
  }, [search])

  // Keep the filtered view linkable — tabs and search live in the URL.
  useEffect(() => {
    const params = new URLSearchParams()
    if (tab !== 'active') params.set('tab', tab)
    if (debounced) params.set('q', debounced)
    setSearchParams(params, { replace: true })
  }, [tab, debounced, setSearchParams])

  // Other pages link here with ?new=idea to open the dialog.
  useEffect(() => {
    if (searchParams.get('new') !== 'idea') return
    setIdeaOpen(true)
    const params = new URLSearchParams(searchParams)
    params.delete('new')
    setSearchParams(params, { replace: true })
  }, [searchParams, setSearchParams])

  function setTab(next: string) {
    const params = new URLSearchParams(searchParams)
    if (next === 'active') params.delete('tab')
    else params.set('tab', next)
    setSearchParams(params, { replace: true })
  }

  const filters = useMemo(
    () => ({
      status: TAB_STATUS[tab],
      search: debounced || undefined,
    }),
    [tab, debounced],
  )

  const load = useCallback(
    (cursor?: string | null, background = false) => {
      const isLoadMore = Boolean(cursor)

      // A background check must not undo Load more.
      const keepRest = background && extended.current

      // Only the newest request may update the list. The current list stays
      // on screen while it reloads.
      const id = ++request.current

      if (isLoadMore) setLoadingMore(true)

      fetchGroupedPosts(filters, cursor)
        .then((res) => {
          if (id !== request.current) return
          setFailed(false)
          setGroups((prev) => {
            if (!prev || (!isLoadMore && !keepRest)) return res.data
            const fresh = new Set(res.data.map((group) => group.trend.id))
            const rest = prev.filter((group) => !fresh.has(group.trend.id))

            return isLoadMore ? [...rest, ...res.data] : [...res.data, ...rest]
          })
          if (!keepRest) {
            setNextCursor(res.next_cursor ?? null)
            extended.current = isLoadMore
          }

          // A tracked generation just landed → celebrate + stop watching it.
          for (const entry of getPendingGenerations()) {
            if (generationLanded(entry, res.data)) {
              clearPendingGeneration(entry.trendId)
              toast.success('Your generated post is ready.')
            }
          }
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
    setGroups(null)
    setFailed(false)
    load()
  }, [load])

  // Poll while a queued generation is still in flight.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden && getPendingGenerations().length > 0) load(null, true)
    }, 5000)

    const onVisible = () => {
      if (!document.hidden) load(null, true)
    }

    document.addEventListener('visibilitychange', onVisible)

    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  async function confirmDelete() {
    if (!pendingDelete) return

    setDeleting(true)

    try {
      if (pendingDelete.type === 'post') {
        await deletePost(pendingDelete.id)
        toast.success('Post deleted.')
      } else {
        const result = await deleteTrendPosts(pendingDelete.id)
        toast.success(result.message)
      }

      setPendingDelete(null)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed.')
    } finally {
      setDeleting(false)
    }
  }

  async function changeStatus(post: ContentPost, status: string) {
    try {
      const result = await updatePostStatus(post.id, status)
      toast.success(result.message)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status change failed.')
    }
  }

  return (
    <div className="mx-auto max-w-[1280px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
      <PageHeader
        title="Studio"
        description="Posts grouped by the trend or idea they came from, so you can compare versions and keep the best one."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => load()} title="Reload the list">
              <ArrowsClockwiseIcon className="size-3.5" />
              Refresh
            </Button>
            <Button size="sm" onClick={() => setIdeaOpen(true)}>
              <NotePencilIcon />
              Write from your idea
            </Button>
          </>
        }
      />

      <Toolbar className="justify-between">
        <FilterGroup label="Show posts" value={tab} options={POST_FILTERS} onChange={setTab} />

        <div className="relative w-full sm:w-64">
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
      </Toolbar>

      {!groups && failed ? (
        <LoadFailed onRetry={() => load()} />
      ) : !groups ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-40 rounded-lg" />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          icon={NotePencilIcon}
          title={debounced ? 'No posts match' : 'No posts here yet'}
          description={
            debounced
              ? 'Try another word.'
              : 'Pick a trend, or write from your own idea. Each version you create is grouped here.'
          }
          action={
            <Button asChild size="sm" variant="outline">
              <Link to="/trends">Browse trends</Link>
            </Button>
          }
        />
      ) : (
        <>
          <div className="space-y-4">
            {groups.map((group) => (
              <TrendGroupCard
                key={group.trend.id}
                group={group}
                onNewVariant={() => setPickerTrendId(group.trend.id)}
                onStatusChange={(post, status) => void changeStatus(post, status)}
                onDeletePost={(post) =>
                  setPendingDelete({
                    type: 'post',
                    id: post.id,
                    title: (post.hook ?? post.title ?? 'this post').trim(),
                  })
                }
                onDeleteGroup={() =>
                  setPendingDelete({
                    type: 'group',
                    id: group.trend.id,
                    title: group.trend.title,
                  })
                }
              />
            ))}
          </div>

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

      <IdeaDialog open={ideaOpen} onOpenChange={setIdeaOpen} onQueued={() => setTimeout(() => load(), 1500)} />

      <FormatPickerDialog
        trendId={pickerTrendId ?? 0}
        open={pickerTrendId !== null}
        onOpenChange={(open) => !open && setPickerTrendId(null)}
        onQueued={() => {
          setTimeout(() => load(), 1500)
        }}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={pendingDelete?.type === 'group' ? 'Delete all posts?' : 'Delete this post?'}
        description={
          pendingDelete?.type === 'group' ? (
            <>
              Every generated post for <strong>{pendingDelete.title}</strong> will be
              permanently removed, including versions and attached images. This cannot be undone.
            </>
          ) : (
            <>
              <strong>{pendingDelete?.title}</strong> will be permanently removed, including its
              version history and attached images. This cannot be undone.
            </>
          )
        }
        confirmLabel={pendingDelete?.type === 'group' ? 'Delete posts' : 'Delete post'}
        onConfirm={() => void confirmDelete()}
        loading={deleting}
      />
    </div>
  )
}

interface GroupCardProps {
  group: PostGroup
  onNewVariant: () => void
  onStatusChange: (post: ContentPost, status: string) => void
  onDeletePost: (post: ContentPost) => void
  onDeleteGroup: () => void
}

function TrendGroupCard({
  group,
  onNewVariant,
  onStatusChange,
  onDeletePost,
  onDeleteGroup,
}: GroupCardProps) {
  const own = group.trend.origin === 'manual'
  const details = [
    own ? 'Your idea' : null,
    group.trend.category?.name ?? 'General',
    group.trend.hack_style ? 'Practical tip' : null,
    group.trend.deleted ? 'Trend removed' : null,
  ].filter(Boolean)

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-border px-4 py-3">
        {own ? null : <ScorePill score={group.trend.trend_score} />}
        <div className="min-w-48 flex-1">
          <h2 className="text-base leading-snug font-semibold tracking-tight">{group.trend.title}</h2>
          <p className="text-xs text-muted-foreground">{details.join(', ')}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={onNewVariant}>
            <SparkleIcon className="size-4" />
            Write another
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={own ? 'Idea actions' : 'Trend actions'}>
                <DotsThreeIcon className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem variant="destructive" onClick={onDeleteGroup}>
                <TrashIcon className="size-4" />
                Delete all {group.post_count === 1 ? 'posts' : `${group.post_count} posts`}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="divide-y divide-border">
        {group.posts.map((post) => (
          <PostRow
            key={post.id}
            post={post}
            onStatusChange={onStatusChange}
            onDelete={onDeletePost}
          />
        ))}
      </div>
    </Card>
  )
}
