export function index(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < 1e9
}
export const key = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(s)
export const item = (s: unknown) => typeof s === 'string' && /^(?:0|[1-9]\d{0,8})$/.test(s)

export type DiffPreview = {
  lines: { kind: 'context' | 'add' | 'remove'; line: number; text: string }[]
  truncated: boolean
}

export function validPreview(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2 ||
      !('truncated' in value) || typeof value.truncated !== 'boolean' ||
      !('lines' in value) || !Array.isArray(value.lines) || value.lines.length > 40) return false
  return value.lines.every(row => row && typeof row === 'object' && Object.keys(row).length === 3 &&
    ['context', 'add', 'remove'].includes(row.kind) && index(row.line) && row.line > 0 &&
    typeof row.text === 'string' && row.text.length <= 4096 && !/[\r\n]/.test(row.text)) &&
    new TextEncoder().encode(JSON.stringify(value)).length <= 16384
}

export interface Task { title: string; task: string }
export interface TaskSettings { model?: string; effort?: string }
/** A task with the settings that the main agent chose for it. */
export interface Proposal extends Task, TaskSettings { account?: string }
export const setting = (s: unknown) => typeof s === 'string' && !!s.trim() && s.length <= 100 && !/[\p{Cc}\p{Cf}]/u.test(s)
export function validProposal(value: unknown): value is Proposal {
  if (!value || typeof value !== 'object') return false
  const { account, model, effort, ...task } = value as Record<string, unknown>
  return validTask(task) && [account, model, effort].every(s => s === undefined || setting(s))
}
export function validTask(value: unknown): value is Task {
  return !!value && typeof value === 'object' && Object.keys(value).length === 2 &&
    'title' in value && typeof value.title === 'string' && !!value.title.trim() && value.title.length <= 80 &&
    !/[\p{Cc}\p{Cf}]/u.test(value.title) &&
    'task' in value && typeof value.task === 'string' && !!value.task.trim() && value.task.length <= 8000 &&
    !/[\p{Cc}\p{Cf}]/u.test(value.task.replace(/[\n\r\t]/g, '')) && !value.task.trimStart().startsWith('/')
}

/** One entry for each field of a question: option indexes, text, or a yes/no value. `null` leaves it out. */
export type Answer = null | boolean | string | number | number[]
export function validAnswers(value: unknown): value is Answer[] {
  const position = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n < 60
  return Array.isArray(value) && value.length <= 20 && value.every(a => a === null || typeof a === 'boolean' || position(a) ||
    (typeof a === 'string' && a.length <= 8000) || (Array.isArray(a) && a.length <= 60 && a.every(position)))
}
