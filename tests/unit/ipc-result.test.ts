import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { toResult } from '../../src/main/ipc/result'

describe('toResult envelope', () => {
  it('wraps a resolved value', async () => {
    await expect(toResult(() => 42)).resolves.toEqual({ ok: true, data: 42 })
  })

  it('wraps a resolved promise', async () => {
    await expect(toResult(async () => ({ a: 1 }))).resolves.toEqual({
      ok: true,
      data: { a: 1 }
    })
  })

  it('keeps a coded error code and message', async () => {
    const err = Object.assign(new Error('会话状态不对'), { code: 'BAD_STATE' })
    await expect(toResult(() => Promise.reject(err))).resolves.toEqual({
      ok: false,
      code: 'BAD_STATE',
      message: '会话状态不对'
    })
  })

  it('falls back to INTERNAL when the error carries no code', async () => {
    await expect(
      toResult(() => {
        throw new Error('plain failure')
      })
    ).resolves.toEqual({ ok: false, code: 'INTERNAL', message: 'plain failure' })
  })

  it('stringifies a non-Error throw', async () => {
    await expect(
      toResult(() => {
        throw 'text failure'
      })
    ).resolves.toEqual({ ok: false, code: 'INTERNAL', message: 'text failure' })
  })

  it('stringifies an object throw that has no message', async () => {
    await expect(toResult(() => Promise.reject({ code: 'CONFLICT' }))).resolves.toEqual({
      ok: false,
      code: 'CONFLICT',
      message: '[object Object]'
    })
  })
})

describe('invoked channels that promise Result actually return an envelope', () => {
  const root = resolve(__dirname, '../..')
  const ipcDir = join(root, 'src/main/ipc')
  const preload = readFileSync(join(root, 'src/preload/index.ts'), 'utf8')

  function files(dir: string): string[] {
    const out: string[] = []
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) out.push(...files(full))
      else if (full.endsWith('.ts')) out.push(full)
    }
    return out
  }

  const resultTyped = new Set<string>()
  const methodStarts = [...preload.matchAll(/^ {2}(\w+)\(/gm)].map((m) => m.index!)
  for (let i = 0; i < methodStarts.length; i++) {
    const block = preload.slice(methodStarts[i], methodStarts[i + 1] ?? preload.length)
    if (!/Promise<\s*Result</.test(block)) continue
    const ch = block.match(/ipcRenderer\.invoke\(\s*['"]([^'"]+)['"]/)
    if (ch) resultTyped.add(ch[1])
  }

  const list = files(ipcDir).filter((f) => !f.endsWith('result.ts'))

  it('finds at least one Result-typed channel', () => {
    expect(resultTyped.size).toBeGreaterThan(20)
  })

  function handlerBody(src: string, startIndex: number): string {
    const open = src.indexOf('(', startIndex)
    let depth = 0
    let i = open
    for (; i < src.length; i++) {
      if (src[i] === '(') depth++
      else if (src[i] === ')') {
        depth--
        if (depth === 0) break
      }
    }
    return src.slice(startIndex, i + 1)
  }

  it('every Result-typed channel goes through toResult or returns an explicit envelope', () => {
    const offenders: string[] = []
    for (const file of list) {
      const src = readFileSync(file, 'utf8')
      for (const m of src.matchAll(/ipcMain\.handle\(\s*['"]([^'"]+)['"]/g)) {
        const channel = m[1]
        if (!resultTyped.has(channel)) continue
        const body = handlerBody(src, m.index!)
        const viaToResult = /toResult\s*(<[^>]*>)?\s*\(/.test(body)
        const explicit = /^\s*(return\s+)?\{\s*ok:/.test(body) || /return\s*\{\s*ok:/.test(body)
        if (!viaToResult && !explicit) offenders.push(`${file.replace(root + '/', '')}:${channel}`)
      }
    }
    expect(offenders).toEqual([])
  })
})

describe('single envelope implementation', () => {
  const root = resolve(__dirname, '../..')
  const ipcDir = join(root, 'src/main/ipc')

  function files(dir: string): string[] {
    const out: string[] = []
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) out.push(...files(full))
      else if (full.endsWith('.ts')) out.push(full)
    }
    return out
  }

  it('defines toResult only in result.ts', () => {
    const owners = files(ipcDir)
      .filter((f) => /function\s+toResult\b/.test(readFileSync(f, 'utf8')))
      .map((f) => f.replace(root + '/', ''))
      .sort()
    expect(owners).toEqual(['src/main/ipc/result.ts'])
  })
})
