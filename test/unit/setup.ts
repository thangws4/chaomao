import { vi } from 'vitest'

// The runners of GitHub can start processes many times slower than a normal computer.
// A longer limit costs nothing when the condition is met, so only a real failure waits for it.
if (process.env.CI) {
  const { waitFor } = vi
  vi.waitFor = (callback, options) => waitFor(callback, typeof options === 'number' ? options * 5 : { ...options, timeout: (options?.timeout ?? 1000) * 5 })
}
