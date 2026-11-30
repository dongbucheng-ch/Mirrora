// 删除注释。设计要点：
//   1. 只删区间不重排 —— 行号偏移由「整行注释连同该行一起删」处理
//   2. 功能性指令（@ts-ignore / eslint-disable / noqa …）默认保留
//   3. 删完可能导致空块（`{}` / `else {}` / `catch {}`），补 `pass` 或留空，
//      交给后续 eslint / tsc 校验兜底
//   4. 默认 dry-run，只有 --write 才落盘
import fs from 'node:fs'
import { commentsOf, walkFiles } from './extract.mjs'

const write = process.argv.includes('--write')
const keepDirectives = !process.argv.includes('--drop-directives')
const roots = process.argv.filter(
  (a) => !a.startsWith('--') && a !== process.argv[0] && a !== process.argv[1]
)
const targets = roots.length ? roots : ['src']

let filesChanged = 0
let removed = 0
let kept = 0
for (const root of targets) {
  for (const file of walkFiles(root, ['.ts', '.vue'])) {
    const src = fs.readFileSync(file, 'utf8')
    const comments = commentsOf(file, src)
    if (!comments.length) continue
    const dropped = comments.filter((c) => {
      if (keepDirectives && c.directive) return false
      // JSX/模板里纯文本注释（<!-- -->）一律删
      return true
    })
    if (!dropped.length) continue
    kept += comments.filter((c) => c.directive).length
    removed += dropped.length

    // 从后往前删，保证前面的 pos 仍然有效
    let out = src
    for (const c of [...dropped].reverse()) {
      let start = c.pos
      let end = c.end
      // 注释独占整行（前后只有空白）时，把整行连同换行一起删
      const lineStart = out.lastIndexOf('\n', start - 1) + 1
      const lineEnd = out.indexOf('\n', end)
      const before = out.slice(lineStart, start)
      const after = out.slice(end, lineEnd < 0 ? out.length : lineEnd)
      if (/^\s*$/.test(before) && /^\s*$/.test(after) && lineEnd >= 0) {
        start = lineStart
        end = lineEnd + 1
      } else {
        // 行内注释：删注释并吃掉紧邻的一个空格，避免留下双空格
        if (out[end] === ' ') end += 1
        else if (c.text.startsWith('//') && out[end] === ' ') end += 1
      }
      out = out.slice(0, start) + out.slice(end)
    }
    if (write) fs.writeFileSync(file, out)
    filesChanged++
  }
}
console.log(
  `${write ? 'WROTE' : 'DRY'} files=${filesChanged} removed=${removed} directivesKept=${kept}`
)
