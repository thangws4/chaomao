import type { Env } from '../../core/env'

// launchSpec passes the adapter's original patch to the factory. Keep the
// association host-only, without putting the account key in the environment.
export const turnUsage = new WeakMap<Env, TurnUsage>()

// One System default per adapter. All actual reads (including retries) go
// through UsageService. Its refresh command is manual, so never request it
// while a poll is in progress or until v1 has recovered from a failed read.
export class TurnUsage {
  private blocked = false
  private timer?: NodeJS.Timeout

  constructor(readonly id: string) {}

  reading() {
    this.cancel()
    this.blocked = true
  }

  settled(failed: boolean) {
    this.blocked = failed
    if (failed) this.cancel()
  }

  schedule(refresh: (id: string) => void) {
    this.cancel()
    // A poll started before the turn might not include its consumption.
    // Recheck the gate when the debounce expires.
    this.timer = setTimeout(() => {
      this.timer = undefined
      if (!this.blocked) refresh(this.id)
    }, 30_000)
    this.timer.unref()
  }

  cancel() {
    clearTimeout(this.timer)
    this.timer = undefined
  }
}
