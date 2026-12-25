/** Colour themes. The colours are in themes.css, and Open Ground's in index.css. */
export const PALETTES = [
  { value: 'ground', label: 'Open Ground', description: 'Pine and marigold' },
  { value: 'harbor', label: 'Harbor', description: 'Navy and amber' },
  { value: 'plum', label: 'Plum', description: 'Aubergine and apricot' },
  { value: 'copper', label: 'Copper', description: 'Warm brown and mint' },
  { value: 'graphite', label: 'Graphite', description: 'Quiet grey and lime' },
  { value: 'contrast', label: 'High contrast', description: 'Easiest to read' },
] as const

export type Palette = (typeof PALETTES)[number]['value']

const KEY = 'td_palette'

function isPalette(value: string | null): value is Palette {
  return PALETTES.some((palette) => palette.value === value)
}

export function readPalette(): Palette {
  try {
    const saved = localStorage.getItem(KEY)

    return isPalette(saved) ? saved : 'ground'
  } catch {
    return 'ground'
  }
}

/** Shows a theme now, without remembering it. */
export function applyPalette(palette: Palette): void {
  document.documentElement.dataset.palette = palette
}

export function savePalette(palette: Palette): void {
  applyPalette(palette)
  try {
    localStorage.setItem(KEY, palette)
  } catch {
    // Storage blocked: the theme still applies until the page is reloaded.
  }
}

/** Follows a change made in another tab. */
export function watchPalette(onChange: (palette: Palette) => void): () => void {
  const listener = (event: StorageEvent) => {
    if (event.key !== KEY) return
    const palette = readPalette()
    applyPalette(palette)
    onChange(palette)
  }
  window.addEventListener('storage', listener)

  return () => window.removeEventListener('storage', listener)
}
