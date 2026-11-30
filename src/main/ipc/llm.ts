import { ipcMain } from 'electron'
import type { Result } from '../../shared/ipc'
import {
  clearApiKey,
  getPublicLlmConfig,
  loadLlmConfig,
  saveLlmConfig,
  type LlmRuntimeConfig
} from '../llm/config-store'
import { listModels } from '../llm/deepseek'

function toResult<T>(fn: () => Promise<T> | T): Promise<Result<T>> {
  return Promise.resolve()
    .then(fn)
    .then(
      (data): Result<T> => ({ ok: true, data }),
      (err): Result<T> => {
        const e = err as { code?: string; message?: string }
        return { ok: false, code: e.code ?? 'INTERNAL', message: e.message ?? String(err) }
      }
    )
}

export function registerLlmIpc(): void {
  loadLlmConfig()

  ipcMain.handle('settings:getLlm', () => toResult(() => getPublicLlmConfig()))

  ipcMain.handle('settings:setLlm', (_e, patch: Partial<LlmRuntimeConfig>) =>
    toResult(() => {
      saveLlmConfig(patch)
      return getPublicLlmConfig()
    })
  )

  ipcMain.handle('settings:clearKey', () =>
    toResult(() => {
      clearApiKey()
      return { cleared: true as const }
    })
  )

  ipcMain.handle('settings:testKey', (_e, override?: { baseUrl?: string; apiKey?: string }) =>
    toResult(async () => {
      const cfg = getPublicLlmConfig()
      const baseUrl = override?.baseUrl ?? cfg.baseUrl
      const apiKey = override?.apiKey ?? (await import('../llm/config-store')).getLlmConfig().apiKey

      if (!apiKey) {
        throw Object.assign(new Error('API Key 为空'), { code: 'NO_API_KEY' })
      }

      const models = await listModels({ baseUrl, apiKey })
      if (models.length === 0) {
        throw Object.assign(new Error('无法获取模型列表，请检查 Key 与网络'), {
          code: 'AUTH_FAILED'
        })
      }
      return { models }
    })
  )
}
