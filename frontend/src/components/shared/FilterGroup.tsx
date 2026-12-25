import { cn } from '@/lib/utils'

interface Props<T extends string> {
  /** Says what is being chosen, for screen readers. */
  label: string
  value: T
  options: ReadonlyArray<{ value: T; label: string; title?: string }>
  onChange: (value: T) => void
  disabled?: boolean
  /** Share the full width between options. */
  fill?: boolean
}

/**
 * One choice from a few. Use this for list filters and settings. Tabs are only
 * for switching between panels, because each tab must control one.
 */
export function FilterGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  fill = false,
}: Props<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn('flex flex-wrap gap-0.5 rounded-md bg-surface-muted p-0.5', fill ? 'w-full' : 'w-fit max-w-full')}
    >
      {options.map((option) => {
        const active = option.value === value

        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            title={option.title}
            onClick={() => !active && onChange(option.value)}
            className={cn(
              'h-8 rounded-sm px-3 text-sm whitespace-nowrap font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              fill && 'flex-1',
              active
                ? 'bg-surface text-foreground shadow-[0_1px_2px_rgb(18_33_27/0.14)] dark:bg-popover'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
