import { defineConfig } from 'vitest/config'

export default defineConfig({
  // See test/unit/setup.ts.
  test: { include: ['test/unit/**/*.test.ts'], passWithNoTests: false, setupFiles: ['test/unit/setup.ts'], testTimeout: process.env.CI ? 60_000 : 5000 }
})
