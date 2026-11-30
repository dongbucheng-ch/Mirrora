// 注释抽取 —— 手写状态机逐字符扫描，正确处理字符串 / 模板 / 正则 / 嵌套插值。
// 不用 typescript 的 scanner 或 leading/trailing 注释 API：实测二者都会漏掉
// 位于空块内（如 `catch {\n /* 忽略 */\n}`）的注释，而这类注释恰恰最多。
//
// 校验方法（见 scripts/comment-audit/verify.mjs）：
//   1. 每个区间必须真以 // 或 /* 开头
//   2. 全部涂白后 TS 重新解析必须无诊断
import fs from 'node:fs'

const DIRECTIVE_PATTERNS = [
  /^\/\/\/\s*<reference\b/,
  /^\/\/\s*@ts-(ignore|expect-error|nocheck)\b/,
  /^\/\/\s*@vite-(ignore|ignore-without-import)\b/,
  /^\/\/\s*eslint-(disable|enable|env|globals)/,
  /^\/\*\s*eslint-(disable|enable)/,
  /^\/\/\s*prettier-ignore\b/,
  /^#\s*noqa\b/,
  /^#\s*type:\s*ignore\b/,
  /^#\s*pragma:\s*no\s*cover\b/,
  /^#\s*fmt:\s*(off|on|skip)\b/
]

export function isDirective(text) {
  return DIRECTIVE_PATTERNS.some((re) => re.test(text.trim()))
}

// 这些字符之后出现的 `/` 是正则起始，而不是除号
const REGEX_PRECEDERS = new Set([
  '(',
  ',',
  '=',
  ':',
  '[',
  '!',
  '&',
  '|',
  '?',
  '{',
  '}',
  ';',
  '+',
  '-',
  '*',
  '%',
  '<',
  '>',
  '~',
  '^',
  ''
])
const REGEX_KEYWORDS = new Set([
  'return',
  'typeof',
  'case',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'yield',
  'await'
])

/** 扫描 JS/TS 源码里的 // 与 /* *\/ 注释，返回 [{start,end}]。 */
export function scanJs(text) {
  const out = []
  let i = 0
  let prevChar = ''
  let prevWord = ''
  const skipString = (quote, from) => {
    let j = from + 1
    while (j < text.length) {
      if (text[j] === '\\') {
        j += 2
        continue
      }
      if (text[j] === quote) return j + 1
      if (quote === '`' && text[j] === '$' && text[j + 1] === '{') {
        j = skipTemplateExpr(j + 2)
        continue
      }
      if (quote !== '`' && text[j] === '\n') return j
      j++
    }
    return j
  }
  const skipTemplateExpr = (from) => {
    let depth = 1
    let j = from
    while (j < text.length && depth > 0) {
      const ch = text[j]
      if (ch === '{') depth++
      else if (ch === '}') depth--
      else if (ch === "'" || ch === '"' || ch === '`') {
        j = skipString(ch, j)
        continue
      } else if (ch === '/' && text[j + 1] === '/') {
        const e = text.indexOf('\n', j)
        j = e < 0 ? text.length : e
        continue
      } else if (ch === '/' && text[j + 1] === '*') {
        const e = text.indexOf('*/', j + 2)
        j = e < 0 ? text.length : e + 2
        continue
      }
      j++
    }
    return j
  }
  while (i < text.length) {
    const c = text[i]
    const n = text[i + 1]
    if (c === '/' && n === '/') {
      const end = text.indexOf('\n', i)
      const e = end < 0 ? text.length : end
      out.push({ start: i, end: e })
      i = e
      continue
    }
    if (c === '/' && n === '*') {
      const end = text.indexOf('*/', i + 2)
      if (end < 0) throw new Error('unclosed block comment at ' + i)
      out.push({ start: i, end: end + 2 })
      i = end + 2
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      i = skipString(c, i)
      prevChar = c
      prevWord = ''
      continue
    }
    if (c === '/' && (REGEX_PRECEDERS.has(prevChar) || REGEX_KEYWORDS.has(prevWord))) {
      let j = i + 1
      let inClass = false
      let closed = false
      while (j < text.length && text[j] !== '\n') {
        const ch = text[j]
        if (ch === '\\') {
          j += 2
          continue
        }
        if (ch === '[') inClass = true
        else if (ch === ']') inClass = false
        else if (ch === '/' && !inClass) {
          closed = true
          j++
          break
        }
        j++
      }
      if (closed) {
        i = j
        prevChar = '/'
        prevWord = ''
        continue
      }
    }
    if (/\s/.test(c)) {
      i++
      continue
    }
    if (/[A-Za-z0-9_$]/.test(c)) {
      let j = i
      while (j < text.length && /[A-Za-z0-9_$]/.test(text[j])) j++
      prevWord = text.slice(i, j)
      prevChar = 'w'
      i = j
      continue
    }
    prevChar = c
    prevWord = ''
    i++
  }
  return out
}

/** 扫描 CSS 注释（跳过字符串）。 */
export function scanCss(inner, offset) {
  const out = []
  let i = 0
  while (i < inner.length) {
    const ch = inner[i]
    if (ch === '"' || ch === "'") {
      const q = ch
      i++
      while (i < inner.length && inner[i] !== q) {
        if (inner[i] === '\\') i++
        i++
      }
      i++
      continue
    }
    if (ch === '/' && inner[i + 1] === '*') {
      const e = inner.indexOf('*/', i + 2)
      if (e < 0) throw new Error('unclosed css comment')
      out.push({ start: offset + i, end: offset + e + 2 })
      i = e + 2
      continue
    }
    i++
  }
  return out
}

/** 找出 Vue SFC 里的 <script> / <style> 块（template 里会有嵌套的 <template #slot>，不能按标签配对）。 */
export function vueSections(src) {
  const sections = []
  for (const tag of ['script', 'style']) {
    const open = new RegExp(`<${tag}\\b[^>]*>`, 'g')
    while (open.exec(src)) {
      const innerStart = open.lastIndex
      const close = src.indexOf(`</${tag}>`, innerStart)
      if (close < 0) throw new Error(`unclosed <${tag}>`)
      sections.push({ tag, innerStart, innerEnd: close })
      open.lastIndex = close
    }
  }
  return sections.sort((a, b) => a.innerStart - b.innerStart)
}

/** 扫描 .vue 全文的注释区间：
 *  script 块用 JS 扫描器，style 块用 CSS 扫描器，
 *  template 区间之外的部分用 HTML 注释扫描（跳过 script/style 内部）。 */
export function scanVue(src) {
  const out = []
  const sections = vueSections(src)
  for (const s of sections) {
    const inner = src.slice(s.innerStart, s.innerEnd)
    if (s.tag === 'script') {
      for (const r of scanJs(inner))
        out.push({ start: s.innerStart + r.start, end: s.innerStart + r.end })
    } else {
      out.push(...scanCss(inner, s.innerStart))
    }
  }
  // HTML 注释：整篇扫描，但跳过 script/style 内部
  let i = 0
  while ((i = src.indexOf('<!--', i)) >= 0) {
    const insideCode = sections.some((s) => i >= s.innerStart && i < s.innerEnd)
    if (insideCode) {
      i += 4
      continue
    }
    const e = src.indexOf('-->', i + 4)
    if (e < 0) throw new Error('unclosed html comment')
    out.push({ start: i, end: e + 3 })
    i = e + 2
  }
  return out.sort((a, b) => a.start - b.start)
}

/** 统一入口：返回 [{pos, end, text, directive}]。 */
export function commentsOf(file, src) {
  const ranges = file.endsWith('.vue') ? scanVue(src) : scanJs(src)
  return ranges.map((r) => {
    const text = src.slice(r.start, r.end)
    return { pos: r.start, end: r.end, text, directive: isDirective(text) }
  })
}

export function walkFiles(root, exts, out = []) {
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    const p = `${root}/${e.name}`
    if (e.isDirectory()) {
      if (!['node_modules', '.venv', 'dist', 'out', '__pycache__'].includes(e.name))
        walkFiles(p, exts, out)
    } else if (exts.some((x) => p.endsWith(x))) out.push(p)
  }
  return out
}
