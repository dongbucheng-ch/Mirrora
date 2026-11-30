import { app } from 'electron'
import { join } from 'node:path'

const DB_FILENAME = 'mirrora.db'

let cached: string | null = null

export function dbPath(): string {
  if (cached) return cached
  const dir = app.getPath('userData')
  cached = join(dir, DB_FILENAME)
  return cached
}

export function setDbPathForTest(path: string | null): void {
  cached = path
}
