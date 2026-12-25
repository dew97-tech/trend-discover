/** Calendar days as YYYY-MM-DD in the browser's time zone. */

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function toDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Noon, so a clock change can never move it to the day before. */
export function fromDay(day: string): Date {
  const [year, month, date] = day.split('-').map(Number)

  return new Date(year, month - 1, date, 12)
}

export function addDays(day: string, count: number): string {
  const date = fromDay(day)
  date.setDate(date.getDate() + count)

  return toDay(date)
}

/** Monday to Sunday weeks that cover a month given as YYYY-MM. */
export function weeksOf(month: string): string[][] {
  const first = `${month}-01`
  const weekday = (fromDay(first).getDay() + 6) % 7
  const weeks: string[][] = []

  for (let day = addDays(first, -weekday); weeks.length === 0 || day.startsWith(month); ) {
    const week = Array.from({ length: 7 }, (_, i) => addDays(day, i))
    weeks.push(week)
    day = addDays(day, 7)
  }

  return weeks
}

export function shiftMonth(month: string, count: number): string {
  const date = fromDay(`${month}-01`)
  date.setMonth(date.getMonth() + count)

  return toDay(date).slice(0, 7)
}

export function isMonth(value: string | null): value is string {
  return value !== null && /^[12]\d{3}-(0[1-9]|1[0-2])$/.test(value)
}

export function formatDay(day: string): string {
  return fromDay(day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

export function nextMonday(from: string): string {
  const weekday = (fromDay(from).getDay() + 6) % 7

  return addDays(from, 7 - weekday)
}
