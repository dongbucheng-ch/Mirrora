import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '../..')
const backend = join(root, 'backend')

function resolvePython(): string {
  const venv = join(root, '.venv/bin/python')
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

interface TypedDictInfo {
  name: string
  keys: string[]
}

function rowContracts(): TypedDictInfo[] {
  const script = `
import json
from app.store.types import IntentRow, ReportRow, SessionRow, TurnRow, WorkspaceRow
out = []
for model in (WorkspaceRow, SessionRow, TurnRow, IntentRow, ReportRow):
    out.append({"name": model.__name__, "keys": sorted(model.__annotations__.keys())})
print(json.dumps(out))
`
  const out = execFileSync(resolvePython(), ['-c', script], {
    cwd: backend,
    encoding: 'utf8',
    timeout: 60_000
  })
  const line = out.split('\n').find((l) => l.trim().startsWith('['))
  if (!line) throw new Error('no row contract output')
  return JSON.parse(line) as TypedDictInfo[]
}

function sqlColumns(): Record<string, string[]> {
  const script = `
import json
from pathlib import Path
import sqlite3, tempfile, os
from app.store import connect, migrate
p = Path(tempfile.mktemp(suffix='.db'))
c = connect(p)
migrate(c)
out = {}
for t in ('workspaces', 'sessions', 'turns', 'question_intents', 'reports'):
    out[t] = sorted(r["name"] for r in c.execute(f"PRAGMA table_info('{t}')"))
c.close()
os.unlink(p)
print(json.dumps(out))
`
  const out = execFileSync(resolvePython(), ['-c', script], {
    cwd: backend,
    encoding: 'utf8',
    timeout: 120_000
  })
  const line = out.split('\n').find((l) => l.trim().startsWith('{'))
  if (!line) throw new Error('no schema output')
  return JSON.parse(line) as Record<string, string[]>
}

describe.skipIf(!hasPython)('python row types match the schema', () => {
  it('every TypedDict key exists in its table', () => {
    const contracts = rowContracts()
    const schema = sqlColumns()
    const tableOf: Record<string, string> = {
      WorkspaceRow: 'workspaces',
      SessionRow: 'sessions',
      TurnRow: 'turns',
      IntentRow: 'question_intents',
      ReportRow: 'reports'
    }

    const missing: string[] = []
    for (const c of contracts) {
      const table = tableOf[c.name]
      const cols = new Set(schema[table] ?? [])
      for (const key of c.keys) {
        if (!cols.has(key)) missing.push(`${c.name}.${key}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('covers the tables the engine exposes', () => {
    const contracts = rowContracts()
    expect(contracts.map((c) => c.name).sort()).toEqual([
      'IntentRow',
      'ReportRow',
      'SessionRow',
      'TurnRow',
      'WorkspaceRow'
    ])
  })
})
