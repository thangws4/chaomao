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
      !('lines' in value) || !Array.isArray(value.lines) || value.lines.length > 10) return false
  return value.lines.every(row => row && typeof row === 'object' && Object.keys(row).length === 3 &&
    ['context', 'add', 'remove'].includes(row.kind) && index(row.line) && row.line > 0 &&
    typeof row.text === 'string' && row.text.length <= 4096 && !/[\r\n]/.test(row.text)) &&
    new TextEncoder().encode(JSON.stringify(value)).length <= 4096
}
