import { cn } from '@/lib/utils'

interface Props {
  className?: string
}

/** A crowded cluster and one marker standing on open ground. */
export function BrandMark({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn('size-7 shrink-0', className)}>
      <rect width="24" height="24" rx="6" fill="var(--rail-hover)" />
      <g fill="var(--rail-muted)">
        <circle cx="15.2" cy="17.6" r="1.7" />
        <circle cx="19" cy="15.6" r="1.7" />
        <circle cx="19" cy="19.4" r="1.7" />
        <circle cx="14.6" cy="13.6" r="1.7" />
      </g>
      <circle cx="7.6" cy="7.6" r="3.4" fill="var(--highlight)" />
    </svg>
  )
}
