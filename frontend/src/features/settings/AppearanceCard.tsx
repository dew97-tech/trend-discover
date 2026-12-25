import { useEffect, useState } from 'react'
import { useTheme } from 'next-themes'
import { Card } from '@/components/ui/card'
import { FilterGroup } from '@/components/shared/FilterGroup'
import { PALETTES, readPalette, savePalette, watchPalette, type Palette } from '@/lib/palettes'

const MODES = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Match system' },
]

export function AppearanceCard() {
  const { theme = 'system', setTheme } = useTheme()
  const [palette, setPalette] = useState<Palette>(readPalette)

  useEffect(() => watchPalette(setPalette), [])

  return (
    <Card id="appearance" className="scroll-mt-20 gap-5 p-5 lg:scroll-mt-8">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Appearance</h2>
        <p className="mt-1 text-sm text-muted-foreground">Kept on this device.</p>
      </div>

      <FilterGroup label="Light or dark" value={theme} options={MODES} onChange={setTheme} />

      <fieldset>
        <legend className="sr-only">Colour theme</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {PALETTES.map((option) => (
            <label
              key={option.value}
              className="cursor-pointer rounded-lg border border-border p-2 transition-colors duration-150 hover:border-input has-checked:border-signal has-checked:ring-1 has-checked:ring-signal has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-surface"
            >
              <input
                type="radio"
                name="palette"
                value={option.value}
                checked={palette === option.value}
                onChange={() => {
                  savePalette(option.value)
                  setPalette(option.value)
                }}
                className="sr-only"
              />
              <PalettePreview palette={option.value} />
              <span className="mt-2 block px-1 text-sm font-medium">{option.label}</span>
              <span className="block px-1 text-xs text-muted-foreground">{option.description}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </Card>
  )
}

/** A tiny app window in that theme's real colours. */
function PalettePreview({ palette }: { palette: Palette }) {
  return (
    <span
      aria-hidden
      data-palette={palette}
      className="flex h-20 overflow-hidden rounded-md border border-border bg-background"
    >
      <span className="flex w-1/4 flex-col gap-1.5 bg-rail p-1.5">
        <span className="h-2 rounded-xs bg-highlight" />
        <span className="h-1 rounded-full bg-rail-muted" />
        <span className="h-1 w-3/4 rounded-full bg-rail-muted" />
      </span>
      <span className="flex flex-1 flex-col gap-1.5 p-2">
        <span className="h-1.5 w-2/3 rounded-full bg-foreground" />
        <span className="flex flex-1 flex-col justify-between rounded-sm border border-border bg-surface p-1.5">
          <span className="h-1 w-full rounded-full bg-muted-foreground" />
          <span className="h-1 w-1/2 rounded-full bg-muted-foreground" />
          <span className="h-2.5 w-8 rounded-xs bg-primary" />
        </span>
      </span>
    </span>
  )
}
