import type { ReactNode } from 'react'

interface Props {
  title: string
  description?: ReactNode
  /** Right-aligned actions (buttons, filters). */
  actions?: ReactNode
}

export function PageHeader({ title, description, actions }: Props) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl leading-tight font-bold tracking-tight">{title}</h1>
        {description ? (
          <p className="max-w-[65ch] text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  )
}
