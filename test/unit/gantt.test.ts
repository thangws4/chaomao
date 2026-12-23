import { expect, it, vi } from 'vitest'
import { withinGanttBudget, type GanttDatabase } from '../../webview/gantt'

function schedule(interval?: string): GanttDatabase {
  return {
    getDateFormat: () => 'YYYY-MM-DD',
    getAxisFormat: () => '%d/%m',
    getTickInterval: () => interval,
    getExcludes: () => [],
    getTasks: () => [
      { startTime: new Date('2026-12-22'), endTime: new Date('2026-12-24') },
      { startTime: new Date('2026-12-29'), endTime: new Date('2026-12-29') }
    ]
  }
}

it('bounds custom Gantt ticks across the resolved domain, including zero-duration milestones', () => {
  expect(withinGanttBudget(schedule())).toBe(true)
  expect(withinGanttBudget(schedule('1day'))).toBe(true)
  expect(withinGanttBudget(schedule('1week'))).toBe(true)
  expect(withinGanttBudget(schedule('1hour'))).toBe(false)
  expect(withinGanttBudget(schedule('100week'))).toBe(false)
})

it('checks excludes before Mermaid can walk the calendar', () => {
  const getTasks = vi.fn()
  expect(withinGanttBudget({ ...schedule(), getExcludes: () => ['weekends'], getTasks })).toBe(false)
  expect(getTasks).not.toHaveBeenCalled()
})

it('requires a nonempty and bounded set of finite ordered task ranges', () => {
  const db = schedule()
  expect(withinGanttBudget({ ...db, getTasks: () => [] })).toBe(false)
  expect(withinGanttBudget({ ...db, getTasks: () => Array(101).fill(db.getTasks()[0]) })).toBe(false)
  for (const end of ['invalid', '2026-12-20', '2032-12-22']) {
    const task = { startTime: new Date('2026-12-22'), endTime: new Date(end) }
    expect(withinGanttBudget({ ...db, getTasks: () => [task] })).toBe(false)
  }
})
