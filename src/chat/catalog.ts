import type { ProviderId } from '../core/types'
import { display } from './patch'
import type { Catalog, Choice, Header } from './protocol'

const storage = 'agentAccounts.chat.models.v1'
type State = { get<T>(key: string): T | undefined; update(key: string, value: unknown): Thenable<void> }

/** Finds a choice by its ID or its name, the way a person or an agent writes it. */
export function findChoice(choices: Choice[] | undefined, name: string) {
  const value = name.trim().toLowerCase()
  return choices?.find(c => c.id.toLowerCase() === value) ?? choices?.find(c => c.name.toLowerCase() === value)
}

/** The models and effort levels of each CLI. Only an open session reports them, so the last ones are kept. */
export class Catalogs {
  constructor(private readonly state: State) {}

  get all() { return this.state.get<Partial<Record<ProviderId, Catalog>>>(storage) ?? {} }

  learn(provider: ProviderId, { models, effort }: Pick<Header, 'models' | 'effort'>) {
    if (!models?.length) return
    const { all } = this
    const choice = ({ id, name }: Choice) => ({ id: display(id), name: display(name) })
    const next = { models: models.map(choice), efforts: effort?.choices.map(choice) ?? all[provider]?.efforts ?? [] }
    if (JSON.stringify(next) !== JSON.stringify(all[provider])) void this.state.update(storage, { ...all, [provider]: next })
  }
}
