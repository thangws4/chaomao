import MarkdownIt from 'markdown-it'
import { expect, it } from 'vitest'
import { math, typeset } from '../../webview/chat/math'

const md = new MarkdownIt({ html: false, linkify: true }).use(math)
const tokens = (text: string) => md.parse(text, {}).flatMap(token => token.children ?? [token])
const formulas = (text: string) => tokens(text).filter(t => t.tag === 'math').map(t => [t.type, t.content])

it('giữ nguyên lệnh TeX, dấu phân cách và dấu đô la được thoát trong công thức', () => {
  const a = '$x_i^2 + \\text{\\$5}$'
  const b = '\\(\\frac{1}{2}\\)'
  expect(formulas('**' + a + '** và ' + b + '.')).toEqual([['math_inline', a], ['math_inline', b]])
  expect(formulas('$1+2$')).toEqual([['math_inline', '$1+2$']])
  expect(formulas('$x$$y$')).toEqual([['math_inline', '$x$'], ['math_inline', '$y$']])
})

it('giữ số tiền và dấu đô la cạnh khoảng trắng hoặc trước chữ số dưới dạng văn bản', () => {
  for (const text of ['costs $5 and $10', '$5', 'US$ 20', '$ x$', '$x $', '$x$2', '$x\nx$', '$HOME/$USER', '${a}-${b}']) {
    expect(formulas(text)).toEqual([])
  }
  expect(tokens('\\$5 và \\$x\\$')[1]).toMatchObject({ type: 'text', content: '$5 và $x$' })
  expect(formulas('costs $5 and $10, then $x$')).toEqual([['math_inline', '$x$']])
})

it('tách khối một dòng và nhiều dòng khỏi đoạn văn kể cả trong danh sách và trích dẫn', () => {
  for (const raw of ['$$a+b$$', '\\[x^2\\]', '$$\na = b \\\\\n  + c\n$$', '\\[\nx + y\n\\]']) {
    for (const text of ['trước\n' + raw + '\nsau', '- ' + raw.replaceAll('\n', '\n  '), '> ' + raw.replaceAll('\n', '\n> ')]) {
      expect(md.parse(text, {})).toContainEqual(expect.objectContaining({ type: 'math_block', content: raw }))
    }
  }
  expect(formulas('> 1. ví dụ\n>    $$\n>    x\n>    $$')).toEqual([['math_block', '$$\nx\n$$']])
  expect(formulas('trước $$x$$ và \\[y\\] sau')).toEqual([['math_block', '$$x$$'], ['math_block', '\\[y\\]']])
})

it('bỏ qua mã, khối mã và liên kết', () => {
  const code = '$x$ \\(y\\) $$z$$ \\[w\\]'
  for (const text of ['`' + code + '`', '```tex\n$$a$$\n' + code + '\n```', '    $$a$$',
    '[' + code + '](https://example.org/$x$)', '<https://example.org/$x$>', 'https://example.org/$x$',
    'www.example.com/$x$', '$5 [$x$](https://example.com)', '$5 https://example.com/$x$']) {
    expect(formulas(text)).toEqual([])
  }
})

it('giữ dấu mở khi đang nhận câu trả lời và vẫn đọc phần Markdown tiếp theo', () => {
  for (const raw of ['$x', '\\(x', '$$x', '\\[x']) {
    const text = raw + ' **sau**\n$y$'
    expect(tokens(text)[1]).toMatchObject({ type: 'text', content: raw + ' ' })
    expect(tokens(text).some(t => t.type === 'strong_open')).toBe(true)
    expect(formulas(text)).toEqual([['math_inline', '$y$']])
  }
  expect(formulas('$$\nx\n\n- **sau**\n\n$$y$$')).toEqual([['math_block', '$$y$$']])
  expect(formulas('$$\nx\n\n$$\ny\n$$')).toEqual([['math_block', '$$\ny\n$$']])
  expect(formulas('- $$\n- x$$')).toEqual([])
  expect(formulas('> \\[\nx\\]')).toEqual([])
  expect(formulas('$x + ``$``')).toEqual([])
})

it('chỉ tạo MathML, giới hạn kích thước và không cho phép liên kết từ TeX', () => {
  expect(typeset('x^2', false)).toContain('<msup>')
  expect(typeset('x^2', false)).not.toContain('katex-html')
  expect(typeset('\\rule{100em}{100em}', true)).toContain('width="10em"')
  expect(typeset('x', true)).toContain('display="block"')
  expect(typeset('\\href{https://example.org}{x}', false)).not.toContain('href=')
})

it('dùng mã gốc nếu TeX sai, mở rộng quá nhiều hoặc dài hơn 5000 ký tự', () => {
  for (const source of ['\\frac{', '\\def\\a{\\a}\\a', 'x'.repeat(5001)]) {
    const raw = '$$' + source + '$$'
    expect(formulas(raw)).toEqual([['math_block', raw]])
    expect(typeset(source, true)).toBeUndefined()
  }
  expect(typeset('x'.padEnd(5000), false)).toContain('<mi>x</mi>')
})
