interface Output {
  appendLine(line: string): void
  dispose(): void
}

export function redact(text: string) {
  return text
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[URL]')
    .replace(/(bearer|basic)\s+[^\s"',}]+/gi, '$1 [redacted]')
    .replace(/((?:\b[\w.-]*(?:token|api[_-]?key|secret|password|authorization)|account[_-]?id|email)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,}]+)/gi, '$1[redacted]')
    .replace(/(?:sk-|ya29\.|AIza|GOCSPX-|eyJ)[\w./+=-]+/g, '[redacted]')
    .replace(/(?:^|(?<=[\s"'<>]))[^\s"'<>]+@[^\s"'<>]+|\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/gi, '[redacted]')
}

export class Log {
  constructor(private readonly output: Output) {}
  write(message: string) { this.output.appendLine(redact(message)) }
  dispose() { this.output.dispose() }
}
