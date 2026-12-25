export const WEEKDAYS = [
  { value: 1, short: 'Mon', long: 'Monday' },
  { value: 2, short: 'Tue', long: 'Tuesday' },
  { value: 3, short: 'Wed', long: 'Wednesday' },
  { value: 4, short: 'Thu', long: 'Thursday' },
  { value: 5, short: 'Fri', long: 'Friday' },
  { value: 6, short: 'Sat', long: 'Saturday' },
  { value: 7, short: 'Sun', long: 'Sunday' },
] as const

export type Repeat = 'daily' | 'weekdays' | 'weekly' | 'custom'

export function repeatOf(days: number[]): Repeat {
  if (days.length === 7) return 'daily'
  if (days.length === 1) return 'weekly'
  if (days.length === 5 && days.every((day) => day <= 5)) return 'weekdays'

  return 'custom'
}

const TIME = { hour: 'numeric', minute: '2-digit' } as const

export const LOCAL_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

/** "08:00" the way the viewer writes times, such as "8:00 AM". */
function clock(runAt: string): string {
  const [hours, minutes] = runAt.split(':').map(Number)

  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString(undefined, TIME)
}

/** Compares zones by what they are, since one zone can have several names. */
function isLocalZone(timezone: string): boolean {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone === LOCAL_ZONE
  } catch {
    return false
  }
}

/** "Every Monday at 8:00 AM", with the zone only when it is not the viewer's. */
export function describeTiming(days: number[], runAt: string, timezone: string): string {
  const repeat = repeatOf(days)
  const chosen = WEEKDAYS.filter((day) => days.includes(day.value))
  const when =
    repeat === 'daily'
      ? 'Every day'
      : repeat === 'weekdays'
        ? 'Every weekday'
        : repeat === 'weekly'
          ? `Every ${chosen[0]?.long ?? 'week'}`
          : chosen.map((day) => day.short).join(', ')

  return `${when} at ${clock(runAt)}${isLocalZone(timezone) ? '' : ` (${timezone})`}`
}

/** A moment in the viewer's own time, such as "Fri, Dec 26, 8:00 AM". */
export function localMoment(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...TIME,
  })
}
