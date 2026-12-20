interface Output {
  appendLine(line: string): void
  dispose(): void
}

export function redact(text: string, limit = 4096) {
  return text.slice(0, limit)
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[URL]')
    .replace(/\bcookie:[^\r\n]*/gi, 'Cookie: [redacted]')
    .replace(/\b(bearer|basic|token)\s+[^\s"',}]+/gi, '$1 [redacted]')
    .replace(/((?:(?<![\w.-])[\w.-]*?(?:token|api[_-]?key|secret|password|authorization|cookie|key)|account[_-]?id|email)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,}]+)/gi, '$1[redacted]')
    .replace(/(?:ghp_|sk-|ya29\.|AIza|GOCSPX-|eyJ)[\w./+=-]+/g, '[redacted]')
    .replace(/(?:^|(?<=[\s"'<>]))[^\s"'<>]+@[^\s"'<>]+|\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/gi, '[redacted]')
}

export class Log {
  constructor(private readonly output: Output) {}
  write(message: string) { this.output.appendLine(redact(message)) }
  dispose() { this.output.dispose() }
}
