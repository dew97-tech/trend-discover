import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeftIcon,
  ArrowsClockwiseIcon,
  CheckCircleIcon,
  CheckIcon,
  CircleNotchIcon,
  CopyIcon,
  FloppyDiskIcon,
  MagicWandIcon,
  PlusIcon,
  SparkleIcon,
  TrashIcon,
  XIcon,
} from '@/lib/icons'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { Field } from '@/components/shared/Field'
import { HelpTip } from '@/components/shared/HelpTip'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { contentFormatLabel } from '@/lib/content-formats'
import { clearDraft, readDraft, writeDraft } from '@/lib/drafts'
import { LINKEDIN_FOLD } from '@/lib/post-format'
import { DESKTOP, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import {
  deletePost,
  fetchPost,
  fetchPosts,
  generatePostHashtags,
  patchPost,
  regeneratePost,
  updatePostStatus,
  type ContentPost,
  type RevisionTarget,
} from '../trends/api'
import { FormatPickerDialog } from '../trends/FormatPickerDialog'
import { RevisionPanel } from './RevisionPanel'
import { PostBodyPreview } from './PostBodyPreview'
import { VisualPanel } from './VisualPanel'

const QUALITY_DIMENSIONS: Array<[string, string, string]> = [
  ['technical_accuracy', 'Technical accuracy', 'Are the claims correct and defensible?'],
  ['novelty', 'Novelty', 'Does it say something non-obvious rather than repeating common knowledge?'],
  ['practical_value', 'Practical value', 'Can a working engineer act on this tomorrow?'],
  ['readability', 'Readability', 'Scannable paragraphs, clean flow, no AI-speak.'],
  ['engagement_potential', 'Engagement', 'Would engineers comment with their own experience?'],
  ['source_confidence', 'Source confidence', 'How well the sources support every claim made.'],
]

const SIDE_PANEL = 'min-w-0 lg:col-start-2 lg:row-start-2'

type EditorTab = 'write' | 'preview' | 'quality' | 'visuals'

/** Remounted per post, so nothing in flight for one post can reach another. */
export function PostEditorPage() {
  const { id } = useParams()

  return <PostEditor key={id} id={id} />
}

function PostEditor({ id }: { id: string | undefined }) {
  const navigate = useNavigate()

  const [post, setPost] = useState<ContentPost | null>(null)
  const [siblings, setSiblings] = useState<ContentPost[]>([])
  const [title, setTitle] = useState('')
  const [hook, setHook] = useState('')
  const [body, setBody] = useState('')
  const [hashtags, setHashtags] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')
  const [includeHashtags, setIncludeHashtags] = useState(true)
  const [suggestingTags, setSuggestingTags] = useState(false)
  const [saving, setSaving] = useState(false)
  const [regenerating, setRegenerating] = useState(false)
  const [copied, setCopied] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [tab, setTab] = useState<EditorTab>('write')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [revisionTarget, setRevisionTarget] = useState<RevisionTarget | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const isDesktop = useMediaQuery(DESKTOP)
  // Writing sits beside the panel on desktop, so "Write" is only a tab on phones.
  const panel: EditorTab = isDesktop && tab === 'write' ? 'preview' : tab

  const show = useCallback((data: ContentPost) => {
    setTitle(data.title ?? '')
    setHook(data.hook ?? '')
    setBody(data.body)
    setHashtags(data.hashtags ?? [])
  }, [])

  useEffect(() => {
    if (!id) return

    let current = true
    setPost(null)
    setDirty(false)
    setLoadFailed(false)

    fetchPost(Number(id))
      .then(({ data }) => {
        if (!current) return
        setPost(data)

        const draft = readDraft(data.id)
        if (!draft) {
          show(data)
          return
        }

        show({ ...data, ...draft })
        setDirty(true)
        toast.info('Restored your unsaved edits.', {
          duration: 15_000,
          action: {
            label: 'Discard them',
            onClick: () => {
              clearDraft(data.id)
              show(data)
              setDirty(false)
            },
          },
        })
      })
      .catch(() => current && setLoadFailed(true))

    return () => {
      current = false
    }
  }, [id, show])

  // Unsaved text survives a reload, a closed tab or an expired session.
  useEffect(() => {
    if (post && dirty) writeDraft(post.id, { title, hook, body, hashtags })
  }, [post, dirty, title, hook, body, hashtags])

  const saveRef = useRef<() => void>(() => undefined)
  const tagTimer = useRef<number | undefined>(undefined)

  useEffect(() => () => clearInterval(tagTimer.current), [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        saveRef.current()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Sibling variants of the same trend — quick comparison/switching.
  useEffect(() => {
    if (!post?.trend_id) return

    fetchPosts({ trend_id: String(post.trend_id), per_page: '50' })
      .then((res) => setSiblings(res.data))
      .catch(() => null)
  }, [post?.trend_id])

  const copyText = useMemo(() => {
    const full = [hook.trim(), body.trim()].filter(Boolean).join('\n\n')

    if (!includeHashtags || hashtags.length === 0) return full

    return `${full}\n\n${hashtags.map((tag) => `#${tag}`).join(' ')}`
  }, [hook, body, hashtags, includeHashtags])

  function handleSave() {
    if (!post) return
    setSaving(true)

    patchPost(post.id, { title, hook, body, hashtags })
      .then(({ data }: { data: ContentPost }) => {
        setPost({ ...data, trend: post.trend })
        setHashtags(data.hashtags ?? hashtags)
        setDirty(false)
        clearDraft(post.id)
        toast.success('Saved as a new version.')
      })
      .catch((err: Error) => toast.error(`${err.message} Your edits are kept on this device.`))
      .finally(() => setSaving(false))
  }

  /**
   * Revisions run against the saved post — flush pending edits first so the
   * AI revises exactly what the author sees.
   */
  async function saveBeforeRevision(): Promise<boolean> {
    if (!post || !dirty) return true

    try {
      const { data }: { data: ContentPost } = await patchPost(post.id, {
        title,
        hook,
        body,
        hashtags,
      })
      setPost({ ...data, trend: post.trend })
      setHashtags(data.hashtags ?? hashtags)
      setDirty(false)
      clearDraft(post.id)

      return true
    } catch {
      toast.error('Could not save your edits first. Try again.')

      return false
    }
  }

  function handleRevisionApplied(updated: ContentPost) {
    setPost({ ...updated, trend: post?.trend })
    show(updated)
    setDirty(false)
    clearDraft(updated.id)
  }

  function handleRegenerate() {
    if (!post) return
    setRegenerating(true)

    regeneratePost(post.id)
      .then(() => {
        toast.info('New version queued. It will appear in Studio.', {
          action: { label: 'Open Studio', onClick: () => navigate('/studio') },
        })
      })
      .catch((err: unknown) =>
        toast.error(err instanceof Error && err.message ? err.message : 'Regeneration failed.'),
      )
      .finally(() => setRegenerating(false))
  }

  async function markPosted(status: string) {
    if (!post) return

    try {
      const result = await updatePostStatus(post.id, status)
      setPost((prev) => (prev ? { ...prev, ...result.data } : prev))
      toast.success(result.message)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status change failed.')
    }
  }

  async function handleCopy() {
    if (!post) return

    try {
      await navigator.clipboard.writeText(copyText)
    } catch {
      toast.error('The browser blocked the clipboard. Turn on Raw text in the preview and copy it there.')
      return
    }

    setCopied(true)
    setTimeout(() => setCopied(false), 2000)

    const message =
      includeHashtags && hashtags.length > 0
        ? 'Copied with hashtags. Paste it into LinkedIn.'
        : 'Copied. Paste it into LinkedIn.'

    toast.success(
      message,
      post.status !== 'published'
        ? {
            action: {
              label: 'Mark as posted',
              onClick: () => void markPosted('published'),
            },
          }
        : undefined,
    )
  }

  async function handleDelete() {
    if (!post) return
    setDeleting(true)

    try {
      await deletePost(post.id)
      clearDraft(post.id)
      toast.success('Post deleted.')
      navigate('/studio')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed.')
      setDeleting(false)
    }
  }

  function addTag(raw: string) {
    const tag = raw.replace(/^#+/, '').replace(/[^A-Za-z0-9]/g, '')
    if (tag === '') return

    setHashtags((prev) => {
      if (prev.some((t) => t.toLowerCase() === tag.toLowerCase())) return prev
      if (prev.length >= 8) {
        toast.error('Maximum 8 hashtags.')
        return prev
      }
      return [...prev, tag]
    })
    setTagInput('')
    setDirty(true)
  }

  function removeTag(tag: string) {
    setHashtags((prev) => prev.filter((t) => t !== tag))
    setDirty(true)
  }

  function handleSuggestHashtags() {
    if (!post || suggestingTags) return

    // The post may already have tags, so wait for the saved ones to change.
    const before = JSON.stringify(post.hashtags ?? [])
    const stop = () => {
      clearInterval(tagTimer.current)
      setSuggestingTags(false)
    }

    setSuggestingTags(true)

    generatePostHashtags(post.id)
      .then(() => {
        const startedAt = Date.now()

        tagTimer.current = window.setInterval(() => {
          fetchPost(post.id)
            .then(({ data }) => {
              const tags = data.hashtags ?? []

              if (tags.length > 0 && JSON.stringify(tags) !== before) {
                stop()
                setHashtags(tags)
                setPost((prev) => (prev ? { ...prev, hashtags: tags } : prev))
                toast.success('New hashtags added.')
              } else if (Date.now() - startedAt > 45_000) {
                stop()
                toast.info('No new hashtags yet. Check the run in Automation.')
              }
            })
            .catch(stop)
        }, 3000)
      })
      .catch((err: Error) => {
        setSuggestingTags(false)
        toast.error(err.message || 'Could not queue hashtag generation.')
      })
  }

  saveRef.current = () => {
    if (dirty && !saving) handleSave()
  }

  if (loadFailed) {
    return (
      <div className="mx-auto flex max-w-[1280px] flex-col items-start gap-4 px-4 py-10 sm:px-8">
        <h1 className="text-2xl font-bold tracking-tight">This post could not be loaded</h1>
        <p className="text-sm text-muted-foreground">It may have been deleted, or the server is unreachable.</p>
        <Button asChild size="sm">
          <Link to="/studio">Back to Studio</Link>
        </Button>
      </div>
    )
  }

  if (!post) {
    return (
      <div aria-busy className="mx-auto max-w-[1280px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <Skeleton className="h-8 w-2/3" />
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-96" />
          <Skeleton className="h-96 max-lg:hidden" />
        </div>
      </div>
    )
  }

  const dimensions = post.quality_breakdown?.dimensions ?? {}
  const issues = post.quality_breakdown?.issues ?? []

  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-8">
      <header className="space-y-3">
        <Link
          to="/studio"
          className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ArrowLeftIcon className="size-4" />
          Studio
        </Link>
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          <h1 className="line-clamp-2 min-w-0 flex-1 basis-80 text-2xl leading-tight font-bold tracking-tight">
            {title || hook || 'Untitled post'}
          </h1>
          <StatusBadge status={post.status} className="mt-1.5" />
        </div>
        <p className="text-sm text-muted-foreground">
          {contentFormatLabel(post.format)}, {post.tone}
          {post.angle ? `, ${post.angle}` : ''}. Version {post.version_count ?? 1}
          {post.trend ? (
            <>
              {' '}
              from{' '}
              <Link to={`/trends?trend=${post.trend.id}`} className="font-medium text-signal underline">
                {post.trend.title}
              </Link>
            </>
          ) : null}
        </p>
      </header>

      {/* Every post written from this trend */}
      <nav aria-label="Posts from the same trend" className="mt-4 flex flex-wrap items-center gap-1.5">
        {siblings.length > 1
          ? siblings.map((sibling) => (
              <Link
                key={sibling.id}
                to={`/studio/${sibling.id}`}
                aria-current={sibling.id === post.id ? 'page' : undefined}
                title={sibling.hook ?? sibling.title ?? undefined}
                className={cn(
                  'flex h-8 items-center rounded-md border px-3 text-sm transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                  sibling.id === post.id
                    ? 'border-transparent bg-signal-soft font-medium text-signal'
                    : 'border-border text-muted-foreground hover:border-border-strong hover:text-foreground',
                )}
              >
                {contentFormatLabel(sibling.format)}, {sibling.tone}
              </Link>
            ))
          : null}
        <Button variant="ghost" size="sm" onClick={() => setPickerOpen(true)}>
          <PlusIcon className="size-4" />
          Write another
        </Button>
      </nav>

      <Tabs
        value={panel}
        onValueChange={(v) => setTab(v as EditorTab)}
        className="mt-5 grid grid-cols-1 items-start gap-x-8 gap-y-4 pb-6 lg:grid-cols-2 lg:grid-rows-[auto_1fr]"
      >
        <TabsList className="w-full lg:col-start-2 lg:row-start-1">
          <TabsTrigger value="write" className="lg:hidden">
            Write
          </TabsTrigger>
          <TabsTrigger value="preview">Preview</TabsTrigger>
          <TabsTrigger value="quality">
            Quality
            {post.quality_score !== null ? (
              <span className="text-xs text-muted-foreground">{Math.round(post.quality_score)}</span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="visuals">Visuals</TabsTrigger>
        </TabsList>

        {/* Write */}
        <TabsContent
          forceMount
          value="write"
          className={cn(
            'space-y-5 lg:col-start-1 lg:row-span-2 lg:row-start-1',
            panel !== 'write' && 'max-lg:hidden',
          )}
        >
          <Field
            label="Internal title"
            htmlFor="post-title"
            help="Never published. It only labels this post inside the app."
          >
            <Textarea
              id="post-title"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                setDirty(true)
              }}
              rows={2}
            />
          </Field>

          <Field
            label="Hook"
            htmlFor="post-hook"
            help="First line of the post. LinkedIn truncates around 210 characters with “see more”."
            hint={
              hook.length > LINKEDIN_FOLD
                ? `${hook.length} characters. LinkedIn hides everything after about ${LINKEDIN_FOLD}.`
                : `${hook.length} characters`
            }
            action={
              <Button
                variant="outline"
                size="xs"
                onClick={() => setRevisionTarget(revisionTarget === 'hook' ? null : 'hook')}
              >
                <MagicWandIcon className="size-3" />
                Suggest a fix
              </Button>
            }
          >
            <Textarea
              id="post-hook"
              value={hook}
              onChange={(e) => {
                setHook(e.target.value)
                setDirty(true)
              }}
              rows={2}
            />
            {revisionTarget === 'hook' ? (
              <RevisionPanel
                postId={post.id}
                target="hook"
                onApplied={handleRevisionApplied}
                onDismiss={() => setRevisionTarget(null)}
                beforeSubmit={saveBeforeRevision}
              />
            ) : null}
          </Field>

          <Field
            label="Body"
            htmlFor="post-body"
            help="The post content. The hook is published as its first line, so don't repeat it here. LinkedIn allows up to 3000 characters."
            hint={
              <span
                className={cn(
                  body.length > 3000 && 'font-medium text-danger',
                )}
              >
                {body.length} / 3000 characters
              </span>
            }
            action={
              <Button
                variant="outline"
                size="xs"
                onClick={() => setRevisionTarget(revisionTarget === 'body' ? null : 'body')}
              >
                <MagicWandIcon className="size-3" />
                Suggest a fix
              </Button>
            }
          >
            <Textarea
              id="post-body"
              value={body}
              onChange={(e) => {
                setBody(e.target.value)
                setDirty(true)
              }}
              rows={16}
              className="text-base leading-relaxed"
            />
            {revisionTarget === 'body' ? (
              <RevisionPanel
                postId={post.id}
                target="body"
                onApplied={handleRevisionApplied}
                onDismiss={() => setRevisionTarget(null)}
                beforeSubmit={saveBeforeRevision}
              />
            ) : null}
          </Field>

          <Field
            label="Hashtags"
            help="3–5 focused tags outperform generic ones. Click a tag to remove it."
            hint={`${hashtags.length} of 8. Copied posts include them at the end.`}
          >
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {hashtags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface-muted py-0.5 pr-1 pl-2 text-sm"
                  >
                    #{tag}
                    <button
                      type="button"
                      aria-label={`Remove #${tag}`}
                      className="rounded-sm text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      onClick={() => removeTag(tag)}
                    >
                      <XIcon className="size-3" />
                    </button>
                  </span>
                ))}
                {hashtags.length === 0 ? (
                  <span className="text-xs text-muted-foreground">
                    No hashtags yet.
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addTag(tagInput)
                    }
                  }}
                  placeholder="Add a tag and press Enter"
                  aria-label="Add a hashtag"
                  spellCheck={false}
                  className="h-8 min-w-40 flex-1"
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => addTag(tagInput)}
                  disabled={tagInput.trim() === ''}
                >
                  Add
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleSuggestHashtags}
                  disabled={suggestingTags}
                >
                  {suggestingTags ? (
                    <CircleNotchIcon className="size-3.5 animate-spin" />
                  ) : (
                    <SparkleIcon className="size-3.5" />
                  )}
                  Suggest with AI
                </Button>
              </div>
            </div>
          </Field>
        </TabsContent>

        <TabsContent value="preview" className={SIDE_PANEL}>
            <PostBodyPreview
              hook={hook}
              body={body}
              hashtags={hashtags}
              includeHashtags={includeHashtags}
              onIncludeHashtagsChange={setIncludeHashtags}
            />
        </TabsContent>

        <TabsContent value="quality" className={SIDE_PANEL}>
            <div className="space-y-5 rounded-lg border border-border bg-card p-5">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="flex items-center gap-1.5 text-base font-semibold tracking-tight">
                  Quality check
                  <HelpTip text="Six dimensions plus automatic checks. 80 and up is ready to post, 60 to 79 needs one read." />
                </h2>
                <p className="text-sm text-muted-foreground">
                  <span className="text-2xl font-bold text-foreground">
                    {post.quality_score !== null ? Math.round(post.quality_score) : '–'}
                  </span>{' '}
                  out of 100
                </p>
              </div>
              <dl className="space-y-2.5">
                {QUALITY_DIMENSIONS.map(([key, label, help]) => (
                  <div key={key} className="flex items-center gap-3">
                    <dt className="flex w-40 shrink-0 items-center gap-1 text-sm text-muted-foreground">
                      {label}
                      <HelpTip text={help} />
                    </dt>
                    <dd className="flex min-w-0 flex-1 items-center gap-3">
                      <Progress value={dimensions[key] ?? 0} aria-label={label} className="min-w-0 flex-1" />
                      <span className="w-7 text-right text-sm">{Math.round(dimensions[key] ?? 0)}</span>
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="border-t border-border pt-4">
                {issues.length > 0 ? (
                  <>
                    <h3 className="text-sm font-semibold">Fix before posting</h3>
                    <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
                      {issues.map((issue, i) => (
                        <li key={i}>{issue}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">No issues flagged.</p>
                )}
              </div>
            </div>
        </TabsContent>

        <TabsContent value="visuals" className={SIDE_PANEL}>
          <VisualPanel post={post} />
        </TabsContent>
      </Tabs>

      {/* Sticky action bar */}
      <div className="sticky bottom-16 z-[var(--z-sticky)] -mx-4 flex items-center gap-2 overflow-x-auto border-t border-border bg-surface px-4 py-3 sm:-mx-8 sm:px-8 lg:bottom-0">
        <Button onClick={handleSave} disabled={saving || !dirty}>
          {saving ? (
            <CircleNotchIcon className="size-4 animate-spin" />
          ) : dirty ? (
            <FloppyDiskIcon className="size-4" />
          ) : (
            <CheckIcon className="size-4" />
          )}
          {dirty ? 'Save' : 'Saved'}
        </Button>
        <Button variant="outline" onClick={handleCopy} disabled={copied}>
          {copied ? <CheckIcon className="size-4 text-success" /> : <CopyIcon className="size-4" />}
          {copied ? 'Copied' : 'Copy for LinkedIn'}
        </Button>
        {post.status !== 'published' ? (
          <Button variant="outline" onClick={() => void markPosted('published')}>
            <CheckCircleIcon className="size-4" />
            Mark as posted
          </Button>
        ) : (
          <>
            <span className="shrink-0 text-sm text-muted-foreground">
              Posted
              {post.published_at ? ` ${new Date(post.published_at).toLocaleDateString()}` : ''}
            </span>
            <Button variant="ghost" size="sm" onClick={() => void markPosted('ready')}>
              Unmark as posted
            </Button>
          </>
        )}
        <Button
          variant="outline"
          onClick={handleRegenerate}
          disabled={regenerating}
          title="Queues a fresh draft with the same style, voice and angle, as a separate post"
        >
          <ArrowsClockwiseIcon className={cn('size-4', regenerating && 'animate-spin')} />
          Rewrite
        </Button>
        <Button
          variant="ghost"
          className="ml-auto text-muted-foreground hover:text-danger"
          onClick={() => setConfirmDelete(true)}
        >
          <TrashIcon className="size-4" />
          Delete post
        </Button>
      </div>

      <FormatPickerDialog
        trendId={post.trend_id}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onQueued={() => navigate('/studio')}
      />

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this post?"
        description={
          <>
            This post will be permanently removed, including its version history and attached
            images. This cannot be undone.
          </>
        }
        confirmLabel="Delete post"
        onConfirm={() => void handleDelete()}
        loading={deleting}
      />
    </div>
  )
}
