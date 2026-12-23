import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The macOS runners of GitHub can need more than the default 5 seconds for a test that starts many processes.
  test: { include: ['test/unit/**/*.test.ts'], passWithNoTests: false, testTimeout: 20_000 }
})
