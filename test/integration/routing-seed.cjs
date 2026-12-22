const { randomUUID } = require('node:crypto')
const production = require('./production.cjs')
exports.deactivate = production.deactivate
exports.activate = async context => {
  if (!context.globalState.get('agentAccounts.v1')) {
    const accounts = [['claude', 'Work'], ['claude', 'Personal'], ['codex', 'Project'], ['antigravity', 'Default']]
      .map(([provider, label], order) => ({
        id: order ? randomUUID() : process.env.ROUTING_FIRST, label, provider, order,
        createdAt: Date.now(), isSystemDefault: provider === 'antigravity'
      }))
    await context.globalState.update('agentAccounts.v1', { version: 1, accounts })
  }
  return production.activate(context)
}
