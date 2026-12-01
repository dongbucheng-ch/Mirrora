// 把 `catch {\n  }` 这类删注释后留下的空块收成 `catch {}`，减少无意义空白。
import fs from 'node:fs'
import { walkFiles } from './extract.mjs'
let n = 0
for (const f of walkFiles('src', ['.ts', '.vue'])) {
  const src = fs.readFileSync(f, 'utf8')
  const out = src.replace(/(catch \((?:[^)]*)\)|\bcatch)\s*\{\s*\n\s*\}/g, '$1 {}')
  if (out !== src) {
    fs.writeFileSync(f, out)
    n++
  }
}
console.log('collapsed in', n, 'files')
