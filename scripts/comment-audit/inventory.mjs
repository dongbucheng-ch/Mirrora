// 列出指定目录下每条说明性注释的 file:line，供人工分类。
// 用法：node scripts/comment-audit/inventory.mjs [根目录...]
import fs from 'node:fs'
import { commentsOf, walkFiles } from './extract.mjs'

const roots = process.argv.slice(2)
const targets = roots.length ? roots : ['src']
let n = 0
for (const root of targets) {
  for (const file of walkFiles(root, ['.ts', '.vue'])) {
    const src = fs.readFileSync(file, 'utf8')
    for (const c of commentsOf(file, src)) {
      if (c.directive) continue
      n++
      const line = src.slice(0, c.pos).split('\n').length
      const firstLine = c.text.split('\n')[0].trim()
      console.log(`${file}:${line}\t${firstLine.slice(0, 90)}`)
    }
  }
}
console.log(`\n说明性注释 ${n} 条`)
