/**
 * Links come from public feeds and AI output, so only web addresses may
 * become an href. Returns null for javascript:, data: and anything else.
 */
export function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null

  try {
    const url = new URL(value)

    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}
