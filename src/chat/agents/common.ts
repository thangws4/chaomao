export class LaunchError extends Error {}

export function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function classifyQuota(error: unknown) {
  if (error instanceof Error && /quota|rate.limit|429/i.test(error.message)) return 'quota'
}
