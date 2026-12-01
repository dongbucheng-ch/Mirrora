import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '../..')
const mainDir = join(root, 'src/main')

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (full.endsWith('.ts')) out.push(full)
  }
  return out
}

function collect(pattern: RegExp, files: string[]): Set<string> {
  const found = new Set<string>()
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(pattern)) found.add(m[1])
  }
  return found
}

const mainFiles = walk(mainDir)
const preloadSrc = readFileSync(join(root, 'src/preload/index.ts'), 'utf8')

function collectAll(pattern: RegExp, files: string[]): string[] {
  const found: string[] = []
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(pattern)) found.push(m[1])
  }
  return found
}

const handleRegistrations = collectAll(/ipcMain\.(?:handle|on)\(\s*['"]([^'"]+)['"]/g, mainFiles)
const sendRegistrations = collectAll(/(?:\.send|broadcast)\(\s*['"]([^'"]+)['"]/g, mainFiles)

const mainHandles = new Set(handleRegistrations)
const mainSends = new Set(sendRegistrations)
const mainOn = collect(/ipcMain\.on\(\s*['"]([^'"]+)['"]/g, mainFiles)
const mainHandle = collect(/ipcMain\.handle\(\s*['"]([^'"]+)['"]/g, mainFiles)

const preloadInvokes = new Set<string>()
const preloadSends = new Set<string>()
const preloadSubscribes = new Set<string>()
for (const m of preloadSrc.matchAll(/ipcRenderer\.invoke\(\s*['"]([^'"]+)['"]/g)) {
  preloadInvokes.add(m[1])
}
for (const m of preloadSrc.matchAll(/ipcRenderer\.send\(\s*['"]([^'"]+)['"]/g)) {
  preloadSends.add(m[1])
}
for (const m of preloadSrc.matchAll(/ipcRenderer\.on\(\s*['"]([^'"]+)['"]/g)) {
  preloadSubscribes.add(m[1])
}

describe('IPC channel contract', () => {
  it('every preload invoke is registered in main', () => {
    const missing = [...preloadInvokes].filter((c) => !mainHandles.has(c)).sort()
    expect(missing).toEqual([])
  })

  it('every preload send is registered in main as a listener', () => {
    const missing = [...preloadSends].filter((c) => !mainOn.has(c)).sort()
    expect(missing).toEqual([])
  })

  it('every preload invoke is registered in main as a handler', () => {
    const missing = [...preloadInvokes].filter((c) => !mainHandle.has(c)).sort()
    expect(missing).toEqual([])
  })

  it('every preload subscription is emitted by main', () => {
    const missing = [...preloadSubscribes].filter((c) => !mainSends.has(c)).sort()
    expect(missing).toEqual([])
  })

  it('uses the domain:action naming scheme', () => {
    const bad = [...mainHandles, ...mainSends].filter((c) => !/^[a-z]+:[a-zA-Z]+$/.test(c)).sort()
    expect(bad).toEqual([])
  })

  it('does not register the same channel twice', () => {
    const dupes = handleRegistrations.filter((c, i) => handleRegistrations.indexOf(c) !== i)
    expect([...new Set(dupes)].sort()).toEqual([])
  })

  it('does not both handle and listen on the same channel', () => {
    const both = [...mainHandle].filter((c) => mainOn.has(c)).sort()
    expect(both).toEqual([])
  })
})

describe('documented channel counts', () => {
  const doc = readFileSync(join(root, 'docs/baseline/contracts.md'), 'utf8')

  function claimed(label: RegExp): number {
    const m = doc.match(label)
    expect(m, `contracts.md 缺少 ${label}`).not.toBeNull()
    return Number(m![1])
  }

  it('main channel count matches the implementation', () => {
    expect(claimed(/main 侧 (\d+) 个唯一通道/)).toBe(mainHandles.size + mainSends.size)
  })

  it('handle/on count matches the implementation', () => {
    expect(claimed(/`ipcMain\.handle\/on` (\d+)/)).toBe(mainHandles.size)
  })

  it('preload method count matches the implementation', () => {
    expect(claimed(/preload 暴露 (\d+) 个方法/)).toBe(
      preloadInvokes.size + preloadSends.size + preloadSubscribes.size
    )
  })

  it('preload breakdown matches the implementation', () => {
    expect(claimed(/invoke (\d+)/)).toBe(preloadInvokes.size)
    expect(claimed(/send (\d+)/)).toBe(preloadSends.size)
    expect(claimed(/on (\d+)/)).toBe(preloadSubscribes.size)
  })
})
