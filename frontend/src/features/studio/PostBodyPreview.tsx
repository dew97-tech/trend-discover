import { useState, type ReactNode } from 'react'
import {
  ChatCircleIcon,
  GlobeIcon,
  PaperPlaneTiltIcon,
  RepeatIcon,
  ThumbsUpIcon,
} from '@/lib/icons'
import { Switch } from '@/components/ui/switch'
import { safeUrl } from '@/lib/safe-url'
import { cn } from '@/lib/utils'
import {
  LINKEDIN_FOLD,
  parsePostBody,
  postStats,
  type PostBlock,
} from '@/lib/post-format'

interface Props {
  hook: string
  body: string
  hashtags: string[]
  includeHashtags: boolean
  onIncludeHashtagsChange: (include: boolean) => void
}

const INLINE_PATTERN = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*)/g

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let lastIndex = 0

  for (const match of text.matchAll(INLINE_PATTERN)) {
    const index = match.index ?? 0

    if (index > lastIndex) nodes.push(text.slice(lastIndex, index))

    const token = match[0]

    if (token.startsWith('**')) {
      nodes.push(
        <strong key={index} className="font-semibold">
          {token.slice(2, -2)}
        </strong>,
      )
    } else if (token.startsWith('`')) {
      nodes.push(
        <code key={index} className="rounded bg-surface-muted px-1 py-0.5 font-mono text-[0.9em]">
          {token.slice(1, -1)}
        </code>,
      )
    } else if (token.startsWith('[')) {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      const href = safeUrl(link?.[2])
      nodes.push(
        href ? (
          <a
            key={index}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-signal underline"
          >
            {link?.[1]}
          </a>
        ) : (
          <span key={index}>{link?.[1] ?? token}</span>
        ),
      )
    } else {
      nodes.push(<em key={index}>{token.slice(1, -1)}</em>)
    }

    lastIndex = index + token.length
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex))

  return nodes
}

function Block({ block }: { block: PostBlock }) {
  if (block.type === 'code') {
    return (
      <div className="relative overflow-hidden rounded-md border border-code-border bg-code">
        {block.lang ? (
          <span className="absolute top-2 right-2 rounded-sm bg-white/10 px-1.5 py-0.5 text-xs tracking-[0.08em] text-white/50 uppercase">
            {block.lang}
          </span>
        ) : null}
        <pre className="overflow-x-auto p-3 font-mono text-[13px] leading-relaxed text-code-foreground">
          {block.lines.join('\n')}
        </pre>
      </div>
    )
  }

  if (block.type === 'list') {
    return (
      <ul className="space-y-1">
        {block.items.map((item, index) => {
          const emojiLed = /^\p{Extended_Pictographic}/u.test(item)

          return (
            <li key={index} className="flex gap-2 leading-relaxed">
              {!emojiLed ? <span className="text-muted-foreground">•</span> : null}
              <span className="whitespace-pre-line">{renderInline(item)}</span>
            </li>
          )
        })}
      </ul>
    )
  }

  return <p className="whitespace-pre-line leading-relaxed">{renderInline(block.text)}</p>
}

/**
 * LinkedIn-style reading preview for a post body. The Rich view renders
 * sections/code/bullets; the Raw view shows exactly what gets copied.
 */
export function PostBodyPreview({
  hook,
  body,
  hashtags,
  includeHashtags,
  onIncludeHashtagsChange,
}: Props) {
  const [raw, setRaw] = useState(false)
  const full = [hook.trim(), body.trim()].filter(Boolean).join('\n\n')
  const blocks = parsePostBody(body)
  const stats = postStats(full)
  const foldAfterHook = stats.hook.length > 120 && stats.characters > LINKEDIN_FOLD

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          <Switch checked={includeHashtags} onCheckedChange={onIncludeHashtagsChange} />
          Hashtags
        </label>
        <label className="flex items-center gap-2" title="Shows exactly what gets copied">
          <Switch checked={raw} onCheckedChange={setRaw} />
          Raw text
        </label>
        <span className={cn('ml-auto text-xs text-muted-foreground', stats.characters > 3000 && 'text-danger')}>
          {stats.characters.toLocaleString()} of 3,000 characters
        </span>
      </div>

      <div className="rounded-lg border border-border bg-surface p-5">
        {/* Post chrome */}
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-signal-soft text-xs font-semibold text-signal">
            You
          </span>
          <div className="text-xs">
            <p className="font-medium">Your name</p>
            <p className="flex items-center gap-1 text-muted-foreground">
              Software Engineer · now · <GlobeIcon className="size-3" />
            </p>
          </div>
        </div>

        {raw ? (
          <div className="whitespace-pre-wrap pt-3 font-sans text-[15px] leading-relaxed">
            {full}
          </div>
        ) : (
          <div className="space-y-3 pt-3 text-[15px]">
            {hook.trim() !== '' ? (
              <p className="whitespace-pre-line leading-relaxed">{renderInline(hook.trim())}</p>
            ) : null}

            {blocks.map((block, index) => (
              <Block key={index} block={block} />
            ))}

            {foldAfterHook ? (
              <p className="border-y border-dashed border-border-strong py-1.5 text-center text-xs text-muted-foreground">
                “see more” fold after ~{LINKEDIN_FOLD} characters
              </p>
            ) : null}
          </div>
        )}

        {includeHashtags && hashtags.length > 0 ? (
          <p className="pt-3 text-sm text-signal">
            {hashtags.map((tag) => `#${tag}`).join(' ')}
          </p>
        ) : null}

        {/* Engagement bar — visual completeness only */}
        <div aria-hidden className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <ThumbsUpIcon className="size-4" /> Like
          </span>
          <span className="flex items-center gap-1">
            <ChatCircleIcon className="size-4" /> Comment
          </span>
          <span className="flex items-center gap-1">
            <RepeatIcon className="size-4" /> Repost
          </span>
          <span className="flex items-center gap-1">
            <PaperPlaneTiltIcon className="size-4" /> Send
          </span>
        </div>
      </div>
    </div>
  )
}
