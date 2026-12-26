import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PALETTES } from '@/lib/palettes'

const css = readFileSync('src/index.css', 'utf8') + readFileSync('src/themes.css', 'utf8')

/** Colours set by the rule whose selector list contains exactly this selector. */
function tokens(selector: string): Record<string, string> {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)
  for (const [, selectors, body] of rules) {
    if (!selectors.split(',').some((part) => part.trim() === selector)) continue
    return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]))
  }
  throw new Error(`No rule for ${selector}`)
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))

  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)

  return (light + 0.05) / (dark + 0.05)
}

const TEXT: Array<[string, string[]]> = [
  ['foreground', ['background', 'surface', 'surface-muted', 'surface-sunken', 'popover', 'signal-soft', 'map-zone']],
  ['muted-foreground', ['background', 'surface', 'surface-muted', 'surface-sunken', 'popover']],
  ['secondary-foreground', ['secondary']],
  ['rail-foreground', ['rail', 'rail-hover']],
  ['rail-muted', ['rail', 'rail-hover']],
  ['highlight-foreground', ['highlight']],
  ['primary-foreground', ['primary', 'primary-hover']],
  ['signal', ['background', 'surface', 'surface-muted', 'signal-soft', 'popover']],
  ['destructive-foreground', ['destructive']],
  ['success', ['success-soft', 'surface']],
  ['warning', ['warning-soft', 'surface']],
  ['danger', ['danger-soft', 'surface']],
  ['info', ['info-soft']],
  ['map-ink', ['map-open']],
]

/** Things that must be seen but are not read: field borders, focus rings, map marks. */
const SHAPES: Array<[string, string[]]> = [
  ['input', ['surface']],
  ['ring', ['background', 'surface']],
  ['map-open', ['surface', 'map-zone']],
  ['highlight', ['rail']],
]

describe.each(PALETTES.map((p) => p.value))('%s theme', (palette) => {
  const light = { ...tokens('[data-palette="ground"]'), ...tokens(`[data-palette="${palette}"]`) }
  const darkOnly = tokens(palette === 'ground' ? '.dark' : `.dark[data-palette="${palette}"]`)
  const dark = { ...light, ...tokens('.dark'), ...darkOnly }

  it.each([['light', light], ['dark', dark]] as const)('is readable in %s mode', (_mode, theme) => {
    const problems: string[] = []
    const check = (pairs: typeof TEXT, minimum: number) => {
      for (const [ink, grounds] of pairs) {
        for (const ground of grounds) {
          const ratio = contrast(theme[ink], theme[ground])
          if (!(ratio >= minimum)) problems.push(`${ink} on ${ground}: ${ratio.toFixed(2)}, needs ${minimum}`)
        }
      }
    }

    check(TEXT, palette === 'contrast' ? 7 : 4.5)
    check(SHAPES, 3)

    expect(problems).toEqual([])
  })

  it.each([['light', light], ['dark', dark]] as const)('tells open ground from the rest in %s mode', (_mode, theme) => {
    const colourfulness = (hex: string) => {
      const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

      return Math.max(...channels) - Math.min(...channels)
    }

    // Open ground has a colour, everything else is grey.
    expect(colourfulness(theme['map-open'])).toBeGreaterThan(60)
    expect(colourfulness(theme['map-rest'])).toBeLessThan(30)
  })

  it('sets every colour again for dark mode, so no light colour leaks through', () => {
    const sharedByDesign = ['highlight', 'highlight-foreground', 'code', 'code-foreground', 'code-border']
    const own = Object.keys(palette === 'ground' ? light : tokens(`[data-palette="${palette}"]`))

    expect(own.filter((key) => !sharedByDesign.includes(key) && !(key in darkOnly))).toEqual([])
  })
})
