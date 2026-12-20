export function index(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < 1e9
}
export const key = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(s)
export const item = (s: unknown) => typeof s === 'string' && /^(?:0|[1-9]\d{0,8})$/.test(s)
