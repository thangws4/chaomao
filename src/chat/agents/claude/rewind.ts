// Runs as its own process: rewind.mjs <session> <message> [apply]. Only the SDK can restore the
// files that Claude Code saved before its edits, and the adapter has no request for it.
import { pathToFileURL } from 'node:url'

interface Sdk {
  query(params: { prompt: AsyncIterable<never>; options: Record<string, unknown> }): {
    rewindFiles(message: string, options: { dryRun: boolean }): Promise<unknown>
  }
}

const [resume, message, apply] = process.argv.slice(2)
const { CHAOMAO_CLAUDE_SDK: sdk, CLAUDE_CODE_EXECUTABLE: cli } = process.env
delete process.env.CHAOMAO_CLAUDE_SDK

async function main() {
  const { query } = await import(pathToFileURL(sdk!).href) as Sdk
  // The prompt never arrives, so no model runs.
  const prompt: AsyncIterable<never> = { [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}) }) }
  const result = await query({ prompt, options: { resume, cwd: process.cwd(), pathToClaudeCodeExecutable: cli,
    enableFileCheckpointing: true, settingSources: [], strictMcpConfig: true } }).rewindFiles(message, { dryRun: apply !== 'apply' })
  process.stdout.write(JSON.stringify(result), () => process.exit())
}
main().catch(() => process.exit(1))
