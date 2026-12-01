import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '../..')
const renderer = join(root, 'src/renderer/src')
const themeFile = join(renderer, 'styles/theme.css')

const SHARED_ONLY = new Set([
  '--ease',
  '--ease-out',
  '--r-block',
  '--r-card',
  '--r-chip',
  '--r-panel',
  '--r-pill',
  '--safe-bottom',
  '--titlebar-h'
])

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (/\.(vue|css|ts)$/.test(name)) out.push(full)
  }
  return out
}

function declarations(css: string): Set<string> {
  return new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))
}

describe('design token discipline', () => {
  it('has no hardcoded colours outside theme.css', () => {
    const offenders: string[] = []
    for (const file of walk(renderer)) {
      if (file === themeFile) continue
      const src = readFileSync(file, 'utf8')
      const matches = [...src.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g)]
      if (matches.length > 0) offenders.push(file.replace(root + '/', ''))
    }
    expect(offenders).toEqual([])
  })

  it('defines every colour token in both themes', () => {
    const css = readFileSync(themeFile, 'utf8')
    const parts = css.split(/:root\[data-theme='light'\]/)
    expect(parts).toHaveLength(2)

    const dark = declarations(parts[0])
    const light = declarations(parts[1])

    const missing = [...dark].filter((t) => !light.has(t) && !SHARED_ONLY.has(t))
    expect(missing.sort()).toEqual([])
  })

  it('keeps a single accent colour', () => {
    const css = readFileSync(themeFile, 'utf8')
    const accents = [...css.matchAll(/--accent:\s*([^;]+);/g)].map((m) => m[1].trim())
    expect(accents).toHaveLength(2)
  })

  it('exposes the semantic tokens the UI relies on', () => {
    const css = readFileSync(themeFile, 'utf8')
    for (const token of ['--danger', '--danger-dim', '--ok', '--warn']) {
      expect(css).toContain(`${token}:`)
    }
  })
})
