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

const mainHandles = collect(/ipcMain\.(?:handle|on)\(\s*['"]([^'"]+)['"]/g, mainFiles)
const mainSends = collect(/(?:\.send|broadcast)\(\s*['"]([^'"]+)['"]/g, mainFiles)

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

  it('every preload send is registered in main', () => {
    const missing = [...preloadSends].filter((c) => !mainHandles.has(c)).sort()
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
    const all = [...mainHandles, ...mainSends]
    expect(new Set(all).size).toBe(all.length)
  })
})
