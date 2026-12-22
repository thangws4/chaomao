// Use the pinned Mermaid parser's resolved dates, including "after", implicit
// starts and durations. A source length limit alone cannot bound D3's tick list.
export interface GanttDatabase {
  getExcludes(): string[]
  getTickInterval(): string | undefined
  getDateFormat(): string
  getAxisFormat(): string
  getTasks(): { startTime: Date; endTime: Date }[]
}

const day = 86_400_000
const units = new Map(Object.entries({
  millisecond: 1, second: 1000, minute: 60_000, hour: 3_600_000,
  day, week: 7 * day, month: 28 * day
}))

export function withinGanttBudget(db: GanttDatabase) {
  // With excludes, getTasks itself can walk every day of an unbounded
  // duration before the range is available. Keep those charts source-only.
  if (db.getExcludes().length || db.getDateFormat().length > 80 || db.getAxisFormat().length > 80) return false
  const tasks = db.getTasks()
  if (!tasks.length || tasks.length > 100) return false
  let earliest = Infinity, latest = -Infinity
  for (const { startTime, endTime } of tasks) {
    const start = startTime?.getTime(), end = endTime?.getTime()
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return false
    earliest = Math.min(earliest, start)
    latest = Math.max(latest, end)
  }
  const span = latest - earliest
  if (span > 5 * 366 * day) return false
  const interval = db.getTickInterval()
  if (!interval) return true // D3 selects a small set of ticks automatically.
  // D3 can filter individual calendar units even for a large stride. Bound
  // both the search for the next tick and the number of units in the domain.
  const match = /^([1-9]\d?)([a-z]+)$/.exec(interval)
  const unit = match && units.get(match[2])
  return !!unit && span <= 120 * unit
}
