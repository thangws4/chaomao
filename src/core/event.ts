export class ChangeEvent<T = void> {
  private readonly listeners = new Set<(value: T) => void>()

  readonly subscribe = (listener: (value: T) => void) => {
    this.listeners.add(listener)
    return { dispose: () => this.listeners.delete(listener) }
  }

  fire(value: T) {
    for (const listener of this.listeners) listener(value)
  }

  dispose() { this.listeners.clear() }
}
