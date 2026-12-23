const { randomUUID } = require('node:crypto')
const production = require('./production.cjs')

exports.activate = async context => {
  const now = Date.now()
  const after = minutes => now + minutes * 60000
  const samples = [
    ['claude', 'Work', 'Max', [
      { windowMinutes: 300, usedPercent: 72, resetsAt: after(133) },
      { windowMinutes: 10080, usedPercent: 86, resetsAt: after(5 * 1440 + 195) }
    ]],
    ['claude', 'Personal', undefined, []],
    ['codex', 'Project', 'Team', [
      { windowMinutes: 300, usedPercent: 34, resetsAt: after(65) },
      { windowMinutes: 10080, usedPercent: 100, resetsAt: after(730) }
    ]],
    ['antigravity', 'Demo', undefined, [
      { label: 'Gemini', windowMinutes: 300, remainingAmount: 18 },
      { label: 'Gemini', windowMinutes: 10080, usedPercent: 12, disabled: true }
    ]]
  ]
  const accounts = samples.map(([provider, label], order) => ({
    id: randomUUID(), label, provider, order, createdAt: now, isSystemDefault: provider === 'antigravity'
  }))
  const cache = samples.map(([, , plan, windows], i) => ({
    checkedAt: now, startedAt: now, snapshot: {
      accountId: accounts[i].id, fetchedAt: i === 3 ? after(-3 * 1440) : now, plan,
      status: windows.length ? 'ok' : 'not_signed_in',
      credits: accounts[i].provider === 'codex' ? { balance: '0' } : undefined,
      windows: windows.map((w, j) => ({ key: String(j), label: '', ...w }))
    }
  }))
  const state = new Map([['agentAccounts.v1', { version: 1, accounts }], ['agentAccounts.usage.v1', cache]])
  const globalState = { get: key => state.get(key), update: async (key, value) => state.set(key, value) }
  await production.activate({ globalState, workspaceState: context.workspaceState, extensionMode: context.extensionMode, subscriptions: context.subscriptions, extensionUri: context.extensionUri, globalStorageUri: context.globalStorageUri })
  return { first: accounts[0].id, order: () => state.get('agentAccounts.v1').accounts.map(a => a.label) }
}
