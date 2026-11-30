// 校验注释抽取保真度。任何一条不成立，strip 就不许落盘。
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { commentsOf, walkFiles } from './extract.mjs'
const require = createRequire(new URL('../../package.json', import.meta.url))
const ts = require('typescript')

const root = process.argv[2] ?? 'src'
let ranges = 0
let bad = 0
for (const file of walkFiles(root, ['.ts', '.vue'])) {
  const src = fs.readFileSync(file, 'utf8')
  const comments = commentsOf(file, src)
  ranges += comments.length
  for (const c of comments) {
    const head = src.slice(c.pos, c.pos + 4)
    if (!(head.startsWith('//') || head.startsWith('/*') || head.startsWith('<!--'))) {
      bad++
      console.log('NOT-A-COMMENT', file, JSON.stringify(c.text.slice(0, 60)))
    }
  }
  if (!file.endsWith('.vue')) {
    const chars = src.split('')
    for (const c of comments)
      for (let i = c.pos; i < c.end; i++) if (chars[i] !== '\n') chars[i] = ' '
    const sf = ts.createSourceFile(file, chars.join(''), ts.ScriptTarget.Latest, true)
    const diags = sf.parseDiagnostics ?? []
    if (diags.length) {
      bad++
      console.log('PARSE-DIAG', file, diags[0].messageText)
    }
  }
}
console.log(`ranges=${ranges} problems=${bad}`)
process.exit(bad ? 1 : 0)
