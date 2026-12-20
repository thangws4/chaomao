// Only skip identical consecutive CRLF lines that would already have fallen
// out of the complete buffer by the end of this write. Keep distinctive lines
// (including typed echoes), the first partial line and the entire visible tail.
export function compact(data: string, capacity: number) {
  if (data.length < Math.max(8192, 3 * capacity) || /[^ -~\r\n]/.test(data)) return data
  let keep = data.length
  for (let i = 0; i <= capacity; i++) {
    keep = data.lastIndexOf('\r\n', keep - 1)
    if (keep <= 0) return data
  }
  let start = data.indexOf('\r\n') + 2
  let from = 0
  let result = ''
  while (start < keep) {
    const end = data.indexOf('\r\n', start) + 2
    const line = data.slice(start, end)
    start = end
    while (start < keep && data.startsWith(line, start)) start += line.length
    if (start > end) {
      result += data.slice(from, end)
      from = start
    }
  }
  return result + data.slice(from)
}
