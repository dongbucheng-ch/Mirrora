// 把当前全部注释按文件归档成 JSON，作为删除前的证据快照。
// 用法：node scripts/comment-audit/archive.mjs > /tmp/comments.json
import fs from 'node:fs'
import { commentsOf, walkFiles } from './extract.mjs'

const out = {}
for (const f of walkFiles('src', ['.ts', '.vue'])) {
  const src = fs.readFileSync(f, 'utf8')
  out[f] = commentsOf(f, src).map((c) => ({
    start: c.pos,
    end: c.end,
    line: src.slice(0, c.pos).split('\n').length,
    directive: c.directive,
    text: c.text
  }))
}
process.stdout.write(JSON.stringify(out, null, 1))
