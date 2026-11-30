/**
 * 文件选择 —— 只有主进程能调 Electron 的 dialog（docs/09 §3 明确）。
 *
 * 渲染层传"要什么类型"，主进程返回绝对路径（引擎要求绝对路径）。
 */
import { dialog, ipcMain } from 'electron'
import type { Result } from '../../shared/ipc'

/** 支持的文件后缀 —— 与 backend/app/ingest/parser.py 的 SUPPORTED_SUFFIXES 一致 */
const FILTERS = [{ name: '简历/JD 文档', extensions: ['pdf', 'docx', 'md', 'txt'] }]

export function registerDialogIpc(): void {
  ipcMain.handle('dialog:pickFiles', async (): Promise<Result<{ paths: string[] }>> => {
    try {
      const result = await dialog.showOpenDialog({
        title: '选择资料文件',
        properties: ['openFile', 'multiSelections'],
        filters: FILTERS
      })

      if (result.canceled) return { ok: true, data: { paths: [] } }
      return { ok: true, data: { paths: result.filePaths } }
    } catch (err) {
      return {
        ok: false,
        code: 'INTERNAL',
        message: err instanceof Error ? err.message : String(err)
      }
    }
  })
}
