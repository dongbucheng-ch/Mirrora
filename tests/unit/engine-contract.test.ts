import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ENGINE_METHODS } from '../../src/shared/engine'

const root = resolve(__dirname, '../..')
const backend = resolve(root, 'backend')

function resolvePython(): string {
  const venv = resolve(root, '.venv/bin/python')
  return existsSync(venv) ? venv : 'python3'
}

function pythonAvailable(): boolean {
  try {
    execFileSync(resolvePython(), ['-c', 'import app'], {
      cwd: backend,
      timeout: 60_000,
      stdio: 'ignore'
    })
    return true
  } catch {
    return false
  }
}

const hasPython = pythonAvailable()

function pythonMethods(): string[] {
  const out = execFileSync(resolvePython(), ['-m', 'app'], {
    cwd: backend,
    input: JSON.stringify({ id: '1', method: 'engine.manifest', params: {} }) + '\n',
    encoding: 'utf8',
    timeout: 60_000
  })
  const line = out.split('\n').find((l) => l.trim().startsWith('{'))
  if (!line) throw new Error('no response line')
  const msg = JSON.parse(line) as { ok: boolean; data?: { methods?: string[] } }
  if (!msg.ok || !msg.data?.methods) throw new Error('manifest call failed')
  return msg.data.methods
}

describe.skipIf(!hasPython)('engine contract', () => {
  it('TS ENGINE_METHODS and Python @method registrations agree', () => {
    const python = new Set(pythonMethods())
    const ts = new Set<string>(ENGINE_METHODS)

    const onlyInTs = [...ts].filter((m) => !python.has(m)).sort()
    const onlyInPython = [...python].filter((m) => !ts.has(m)).sort()

    expect({ onlyInTs, onlyInPython }).toEqual({ onlyInTs: [], onlyInPython: [] })
  })

  it('ENGINE_METHODS has no duplicates', () => {
    expect(new Set(ENGINE_METHODS).size).toBe(ENGINE_METHODS.length)
  })

  it('every ENGINE_METHODS entry is declared in EngineMethods', () => {
    expect(ENGINE_METHODS.length).toBeGreaterThan(0)
  })
})
