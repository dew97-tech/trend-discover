/** Unsaved editor text, kept locally so a reload or expired session loses nothing. */
export interface LocalDraft {
  title: string
  hook: string
  body: string
  hashtags: string[]
}

const PREFIX = 'td_draft_'

export function readDraft(postId: number): LocalDraft | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(PREFIX + postId) ?? 'null') as LocalDraft | null

    return parsed && typeof parsed.body === 'string' && Array.isArray(parsed.hashtags) ? parsed : null
  } catch {
    return null
  }
}

export function writeDraft(postId: number, draft: LocalDraft): void {
  try {
    localStorage.setItem(PREFIX + postId, JSON.stringify(draft))
  } catch {
    // Storage full or blocked: saving to the server still works.
  }
}

export function clearDraft(postId: number): void {
  localStorage.removeItem(PREFIX + postId)
}

export function clearAllDrafts(): void {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(PREFIX)) localStorage.removeItem(key)
  }
}
