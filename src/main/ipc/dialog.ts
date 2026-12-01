import { dialog, ipcMain } from 'electron'
import type { Result } from '../../shared/ipc'

const FILTERS = [{ name: '简历/JD 文档', extensions: ['pdf', 'docx', 'md', 'txt'] }]

export function registerDialogIpc(): void {
  ipcMain.handle('dialog:pickDirectory', async (): Promise<Result<{ paths: string[] }>> => {
    try {
      const result = await dialog.showOpenDialog({
        title: '选择资料文件夹',
        properties: ['openDirectory']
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
