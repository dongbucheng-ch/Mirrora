'use strict'

function isFunctional(raw) {
  const t = raw.trim()
  return (
    /^\/\/\/\s*<reference\b/.test(t) ||
    /^\/\/\s*@ts-(ignore|expect-error|nocheck)\b/.test(t) ||
    /^\/\/\s*@vite-/.test(t) ||
    /^\/\/\s*eslint-(disable|enable|env|globals)/.test(t) ||
    /^\/\*\s*eslint-(disable|enable)/.test(t) ||
    /^\/\/\s*prettier-ignore\b/.test(t) ||
    /^#\s*noqa\b/i.test(t) ||
    /^#\s*type:\s*ignore\b/i.test(t) ||
    /^#\s*pragma:\s*no\s*cover\b/i.test(t) ||
    /^#\s*fmt:\s*(off|on|skip)\b/i.test(t)
  )
}

function meaningful(text) {
  return (
    text
      .replace(/^\/\/+/, '')
      .replace(/^\/\*+/, '')
      .replace(/\*+\/$/, '')
      .replace(/^[\s*]+/gm, '')
      .trim().length > 0
  )
}

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description: '禁止说明性注释；理由与实测数据写入 docs/decisions/ 的 ADR',
      recommended: false
    },
    schema: [
      {
        type: 'object',
        properties: { baseline: { type: 'object' } },
        additionalProperties: false
      }
    ],
    messages: {
      banned:
        '禁止说明性注释（ADR-0003）。把「为什么」写进 docs/decisions/。功能性指令（@ts-ignore / eslint-disable / noqa）不受限。',
      baselineReadme:
        '注释总预算已耗尽（eslint-comments-baseline.json，只降不升）。删掉注释，或先降低基线。'
    }
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode()
    const options = context.options[0] ?? {}
    const baseline = options.baseline ?? {}
    const file = context.filename ?? context.getFilename()
    // 基线键统一成仓库相对路径（POSIX 分隔符）
    const repoRoot = process.cwd().replace(/\\/g, '/')
    const rel = file.replace(/\\/g, '/').replace(repoRoot + '/', '')
    const budget = baseline[rel] ?? 0
    const comments = sourceCode.getAllComments().filter((c) => {
      const raw = sourceCode.getText(c)
      return !isFunctional(raw) && meaningful(raw)
    })
    return {
      Program() {
        if (!comments.length) return
        const allowed = new Set()
        if (budget > 0) {
          // 基线只放行最早出现的 N 条，保证删除靠前的注释不会让靠后的「补位」
          for (const c of comments.slice(0, budget)) allowed.add(c)
        }
        for (const c of comments) {
          if (allowed.has(c)) continue
          context.report({ loc: c.loc, messageId: 'banned' })
        }
      }
    }
  }
}
