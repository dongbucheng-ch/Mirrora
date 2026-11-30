/**
 * 数据库路径解析。
 *
 * 为什么单独一个文件：
 *   引擎的每个方法都要 dbPath（app/core/config.py 强制绝对路径，
 *   且不接受相对路径）。如果每个调用点自己拼，迟早出现两个路径。
 *
 * 为什么用 app.getPath('userData')：
 *   打包后 `__dirname` / `app.getAppPath()` 都可能指向 asar 内部（只读），
 *   而 SQLite 需要可写的 WAL 目录。userData 是唯一正确的位置。
 *   docs/09 §7 也强调了「路径一律由 Node 传入，Python 不许自己猜」。
 */
import { app } from 'electron'
import { join } from 'node:path'

const DB_FILENAME = 'mirrora.db'

let cached: string | null = null

/** 返回数据库绝对路径。首次调用时创建 userData 目录。 */
export function dbPath(): string {
  if (cached) return cached
  const dir = app.getPath('userData')
  cached = join(dir, DB_FILENAME)
  return cached
}

/** 测试用：覆盖路径。传 null 恢复默认。 */
export function setDbPathForTest(path: string | null): void {
  cached = path
}
