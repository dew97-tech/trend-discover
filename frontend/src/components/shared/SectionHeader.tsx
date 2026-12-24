import type { ReactNode } from 'react'

interface Props {
  title: string
  /** Inline help rendered next to the title. */
  help?: ReactNode
  /** Right-aligned link or action. */
  actions?: ReactNode
}

export function SectionHeader({ title, help, actions }: Props) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-3">
      <h2 className="flex items-center gap-1.5 text-base font-semibold tracking-tight">
        {title}
        {help}
      </h2>
      {actions}
    </div>
  )
}
