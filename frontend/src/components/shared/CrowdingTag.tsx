import { CROWDING_LABELS, crowding } from '@/lib/scores'
import { cn } from '@/lib/utils'

interface Props {
  saturation: number
  className?: string
}

/** Says how covered a topic already is. Marigold is reserved for open ones. */
export function CrowdingTag({ saturation, className }: Props) {
  const level = crowding(saturation)

  return (
    <span
      title={`Crowding ${Math.round(saturation)} out of 100. Lower means fewer sources cover it.`}
      className={cn('inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground', className)}
    >
      <span
        aria-hidden
        className={cn(
          'size-2 rounded-full',
          level === 'open' && 'bg-highlight ring-1 ring-foreground/40',
          level === 'filling' && 'border border-input',
          level === 'crowded' && 'bg-input',
        )}
      />
      {CROWDING_LABELS[level]}
    </span>
  )
}
