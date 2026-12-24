import type { ReactNode } from 'react'
import { BrandMark } from '@/components/layout/BrandMark'

interface Props {
  title: string
  description: string
  children: ReactNode
}

// [crowding 0-100, score 0-100]. Illustrative, and labelled as such on the page.
const CROWD: Array<[number, number]> = [
  [44, 40], [51, 62], [55, 34], [58, 78], [62, 50], [66, 66], [68, 30], [71, 84], [73, 44],
  [76, 58], [79, 72], [82, 36], [85, 88], [87, 52], [90, 66], [93, 42], [38, 22], [27, 34], [16, 18],
]
const OPEN: Array<[number, number]> = [[12, 82], [24, 68], [19, 92]]

/** Shared frame for sign in and registration. */
export function AuthLayout({ title, description, children }: Props) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[1.1fr_1fr]">
      <aside className="hidden flex-col gap-10 bg-rail p-12 text-rail-foreground lg:flex">
        <div className="flex items-center gap-2.5">
          <BrandMark />
          <span className="font-bold tracking-tight">Trend Discover</span>
        </div>

        <div className="space-y-4">
          <p className="max-w-[16ch] text-5xl leading-[1.05] font-bold tracking-[-0.03em] text-balance">
            Write about it before everyone else does.
          </p>
          <p className="max-w-[46ch] leading-relaxed text-rail-muted">
            Trend Discover reads the sources engineers read, scores every story, and shows you which
            good ones are still uncrowded.
          </p>
        </div>

        <figure className="flex min-h-0 flex-1 flex-col justify-end gap-3">
          <svg
            viewBox="0 0 100 62"
            className="w-full max-w-xl"
            role="img"
            aria-label="Example map: most topics cluster where coverage is heavy, three stand alone where it is light."
          >
            <rect width="34" height="28" rx="1.5" fill="var(--rail-hover)" />
            <path d="M0 0V62H100" fill="none" stroke="var(--rail-border)" strokeWidth="0.4" />
            {CROWD.map(([x, y]) => (
              <circle key={`${x}-${y}`} cx={x} cy={62 - y * 0.62} r="1.5" fill="var(--rail-muted)" opacity="0.65" />
            ))}
            {OPEN.map(([x, y]) => (
              <circle key={`${x}-${y}`} cx={x} cy={62 - y * 0.62} r="2.3" fill="var(--highlight)" />
            ))}
          </svg>
          <figcaption className="flex max-w-xl justify-between text-sm text-rail-muted">
            <span>Few sources cover it</span>
            <span>Example data</span>
            <span>Already everywhere</span>
          </figcaption>
        </figure>
      </aside>

      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex items-center gap-2.5 pb-4 lg:hidden">
            <BrandMark />
            <span className="font-bold tracking-tight">Trend Discover</span>
          </div>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
          {children}
        </div>
      </main>
    </div>
  )
}
