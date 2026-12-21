// Replay the fake agent's projected items in a temporary tab. This keeps the
// real pending request intact while capturing different stages of the turn.
export function previewTab() {
  const original = window.lastPatch
  const current = original.tabs.find(t => t.id === original.active)
  const tab = { ...current, id: crypto.randomUUID(), status: 'idle', label: 'Antigravity · Demo',
    header: { ...current.header, account: 'Demo' } }
  const patch = (status, changes) => window.dispatchEvent(new MessageEvent('message', { data: {
    type: 'patch', active: tab.id, tabs: [...original.tabs, { ...tab, status }],
    patches: [{ tab: tab.id, items: changes }]
  } }))
  patch('idle', [])
  const items = window.readerItems.filter(Boolean)
  const tail = items.slice(items.findLastIndex(item => item.kind === 'user'))
  const [user, thought, plan, read, assistant, edit] = tail
  if (!edit?.diffs?.[0].preview) return false
  const ordered = [user, plan, thought, read,
    { ...read, toolKind: 'search', title: 'minutes', locations: [], output: '' }, edit,
    { ...read, toolKind: 'execute', title: 'pnpm test', locations: [], output: '3/3' },
    { kind: 'subagent', name: 'Review', task: 'Kiểm tra các mốc 0, 30 và 60 giây.', state: 'running' },
    assistant].map((item, id) => ({ ...item, id: String(id) }))
  window.stage = {
    start() { patch('running', [ordered[0], ordered[1], { ...ordered[2], streaming: true }]) },
    work() { patch('running', [...ordered.slice(2, 6), { ...ordered[6], status: 'in_progress' }, ordered[7]]) },
    finish() { patch('idle', [
      { ...ordered[1], entries: plan.entries.map(e => ({ ...e, status: 'completed' })) },
      ordered[6], { ...ordered[7], state: 'completed' }, { ...ordered[8], streaming: false }
    ]) },
    error() { patch('idle', [{ id: '9', kind: 'user', attachments: [], text: 'Kiểm tra toàn bộ dự án.' },
      { id: '10', kind: 'notice', text: 'Đã ngắt kết nối.' },
      { id: '11', kind: 'error', message: 'CLI không hoàn thành lượt. Hãy thử lại.' }]) },
    restore() { window.dispatchEvent(new MessageEvent('message', { data: { ...original, patches: [] } })) }
  }
  return true
}
