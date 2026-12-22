import type { CreateElicitationRequest } from '@agentclientprotocol/sdk/unstable'
import { record } from './agents/common'
import type { Answer } from './validation'

export interface QuestionField {
  title: string
  description?: string
  type: 'one' | 'many' | 'text' | 'number' | 'boolean'
  options?: { label: string; description?: string }[]
  required?: boolean
  integer?: boolean
}
type Field = QuestionField & { key: string; values?: string[] }

const text = (value: unknown, limit: number) => typeof value === 'string' && value.trim() ? value.trim().slice(0, limit) : undefined

function choices(source: unknown): Pick<Field, 'options' | 'values'> | undefined {
  if (!record(source)) return
  const titled = Array.isArray(source.oneOf) ? source.oneOf : source.anyOf
  const entries = Array.isArray(titled) ? titled.map(o => record(o) ? { value: o.const, label: o.title, description: o.description } : {})
    : Array.isArray(source.enum) ? source.enum.map(value => ({ value })) : undefined
  if (!entries?.length || entries.length > 60) return
  const values: string[] = [], options: Field['options'] = []
  for (const entry of entries) {
    if (!('value' in entry) || typeof entry.value !== 'string') return
    values.push(entry.value)
    options.push({ label: text('label' in entry && entry.label, 200) ?? entry.value.slice(0, 200),
      description: text('description' in entry && entry.description, 400) })
  }
  return { options, values }
}

/** Reads a form that an agent or an MCP server asks for. Returns nothing if this chat cannot show it faithfully. */
export function readForm(request: CreateElicitationRequest) {
  const schema = request.mode === 'form' && 'requestedSchema' in request ? request.requestedSchema : undefined
  if (!record(schema) || !record(schema.properties ?? {})) return
  const required = Array.isArray(schema.required) ? schema.required : []
  const entries = Object.entries(schema.properties ?? {})
  if (entries.length > 20) return
  const fields: Field[] = []
  for (const [key, property] of entries) {
    if (!record(property)) return
    const codex = record(property._meta) && record(property._meta.codex) ? property._meta.codex : {}
    // A secret must never be typed into a conversation.
    if (codex.isSecret === true) return
    const list = property.type === 'array' ? choices(property.items) : property.type === 'string' ? choices(property) : undefined
    const type = property.type === 'array' ? 'many' : property.type === 'string' ? list ? 'one' : 'text' :
      property.type === 'number' || property.type === 'integer' ? 'number' : property.type === 'boolean' ? 'boolean' : undefined
    if (!type || (type === 'many' && !list)) return
    const description = text(property.description, 1000)
    fields.push({ key, type, title: text(property.title, 1000) ?? key.slice(0, 200), ...(description && { description }), ...(property.type === 'integer' && { integer: true }),
      ...(required.includes(key) && { required: true }), ...list })
  }
  return { message: text(request.message, 4000) ?? '', fields }
}

/** Turns the answers into the form content, and into text for the conversation. */
export function formContent(fields: Field[], answers: Answer[]) {
  if (answers.length !== fields.length) return
  const content: Record<string, string | number | boolean | string[]> = {}
  const shown: string[] = []
  for (const [i, { key, type, values, options, required, integer }] of fields.entries()) {
    const answer = answers[i]
    let value: string | number | boolean | string[] | undefined
    let label = ''
    if (type === 'one' && typeof answer === 'number') {
      value = values![answer]
      if (value === undefined) return
      label = options![answer].label
    } else if (type === 'many' && Array.isArray(answer)) {
      const picked = [...new Set(answer)]
      if (picked.some(n => values![n] === undefined)) return
      if (picked.length) value = picked.map(n => values![n])
      label = picked.map(n => options![n].label).join(', ')
    } else if (type === 'boolean' && typeof answer === 'boolean') {
      value = answer
      label = String(answer)
    } else if (type === 'text' && typeof answer === 'string') {
      value = label = answer.trim()
    } else if (type === 'number' && typeof answer === 'string' && answer.trim()) {
      value = Number(answer)
      if (integer ? !Number.isSafeInteger(value) : !Number.isFinite(value)) return
      label = answer.trim()
    } else if (answer !== null && answer !== '') return
    if (value === undefined || value === '') {
      if (required) return
      continue
    }
    content[key] = value
    shown.push(label)
  }
  return { content, shown }
}
