import { SCORE_TIER_CLASS, scoreTier } from '@/lib/scores'
import { cn } from '@/lib/utils'

interface Props {
  score: number
  className?: string
}

/** Trend score tile. Darker pine means a higher score. */
export function ScorePill({ score, className }: Props) {
  return (
    <span
      title="Trend score out of 100"
      className={cn(
        'inline-flex h-7 w-9 shrink-0 items-center justify-center rounded-sm text-sm font-semibold tabular-nums',
        SCORE_TIER_CLASS[scoreTier(score)],
        className,
      )}
    >
      {Math.round(score)}
    </span>
  )
}
