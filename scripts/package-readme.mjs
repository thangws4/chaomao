import { readFile, writeFile } from 'node:fs/promises'

// The internal VSIX has no public repository URL for the review screenshots.
const source = await readFile('README.md', 'utf8')
const readme = source.replace(/<!-- screenshots -->[\s\S]*?<!-- \/screenshots -->\n\n/, '')
if (readme.includes('docs/reviews/')) throw new Error('README trong VSIX còn liên kết đến ảnh review')
await writeFile('dist/README.md', readme)
