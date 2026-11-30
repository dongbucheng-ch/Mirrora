/**
 * engine（Python 本地引擎）相关的 IPC 通道。
 *
 * 命名：目录 ipc/ 已表达"这是 IPC 层"，文件名表达"这是哪个领域的 IPC"。
 * 所以这里是 engine.ts 而不是 sidecar.ts —— 后者只说明归属，没说明职责。
 *
 * 渲染层不直接碰 child_process —— 通过 preload 白名单暴露这几个 invoke。
 * 返回统一信封 {ok, data} / {ok, error}，与 docs/03 的约定一致。
 */
import { ipcMain } from 'electron'
import * as engine from '../engine/client'
import type { Result } from '../../shared/ipc'

/** 把异常转成渲染层能处理的结构，不 throw 出去 */
function toResult<T>(fn: () => Promise<T>): Promise<Result<T>> {
  return fn().then(
    (data): Result<T> => ({ ok: true, data }),
    (err): Result<T> => {
      const e = err as { code?: string; message?: string }
      return {
        ok: false,
        code: e.code ?? 'INTERNAL',
        message: e.message ?? String(err)
      }
    }
  )
}

export function registerEngineIpc(): void {
  ipcMain.handle('engine:ping', () => toResult(() => engine.call('ping', {})))

  ipcMain.handle('engine:migrate', (_e, dbPath: string) =>
    toResult(() => engine.call('db.migrate', { dbPath }))
  )

  ipcMain.handle('engine:isAvailable', () => engine.isAvailable())
}
