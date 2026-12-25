export type ScoreTier = 'high' | 'medium' | 'low'

export function scoreTier(score: number): ScoreTier {
  if (score >= 75) return 'high'
  if (score >= 55) return 'medium'
  return 'low'
}

/** One hue, light to dark: a low score is not an error. */
export const SCORE_TIER_CLASS: Record<ScoreTier, string> = {
  high: 'bg-primary text-primary-foreground',
  medium: 'bg-signal-soft text-signal',
  low: 'bg-surface-muted text-muted-foreground',
}

export type Crowding = 'open' | 'filling' | 'crowded'

/**
 * Cut-offs for the API's saturation score. A story in one of six sources
 * lands near 13 and one in half of them passes 40, so most values sit low.
 */
export const OPEN_BELOW = 25
export const CROWDED_FROM = 45

export function crowding(saturation: number): Crowding {
  if (saturation < OPEN_BELOW) return 'open'
  if (saturation < CROWDED_FROM) return 'filling'
  return 'crowded'
}

export const CROWDING_LABELS: Record<Crowding, string> = {
  open: 'Open',
  filling: 'Filling up',
  crowded: 'Crowded',
}

/** Open ground: a solid score on a topic few sources cover yet. */
export const OPEN_GROUND_MIN_SCORE = 55

export function isOpenGround(scores: { trend: number; saturation: number }): boolean {
  return scores.trend >= OPEN_GROUND_MIN_SCORE && scores.saturation < OPEN_BELOW
}

export const SCORE_HELP: Record<string, string> = {
  trend: 'Overall ranking score (freshness, buzz, practical value, originality, focus, crowding).',
  freshness: 'How recently the story surfaced — fades over ~1.5 days per halving.',
  momentum: 'Buzz: engagement per hour since the story was first seen.',
  relevance: 'How well the story matches your technology and category list.',
  usefulness: 'Practical engineering value — tip/how-to phrasing gets a boost.',
  focus: 'Alignment with your focus topics (Laravel, PHP/TS, React, Next.js, databases).',
  novelty: 'Originality: how fresh and under-covered the story is — high means it is not everywhere yet.',
  saturation: 'Crowding: how much this topic is already discussed across sources. Lower is better.',
}

/** User-facing names for score dimensions (keys match the API). */
export const SCORE_LABELS: Record<string, string> = {
  freshness: 'Freshness',
  momentum: 'Buzz',
  relevance: 'Topic match',
  usefulness: 'Practical value',
  focus: 'Focus match',
  novelty: 'Originality',
  saturation: 'Crowding',
}
