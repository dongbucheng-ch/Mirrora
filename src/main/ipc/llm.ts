/**
 * LLM 配置的 IPC。
 *
 * 安全底线（docs/03 §2）：settings:get 永不返回 apiKey，只返回 hasApiKey。
 */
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
  // 启动时把已加密的 key 读进内存（否则第一场面试会报 NO_API_KEY）
  loadLlmConfig()

  ipcMain.handle('settings:getLlm', () => toResult(() => getPublicLlmConfig()))

  ipcMain.handle('settings:setLlm', (_e, patch: Partial<LlmRuntimeConfig>) =>
    toResult(() => {
      saveLlmConfig(patch)
      // 保存后回传 public 形状（不含 key），让界面能立刻更新"已配置"状态
      return getPublicLlmConfig()
    })
  )

  ipcMain.handle('settings:clearKey', () =>
    toResult(() => {
      clearApiKey()
      return { cleared: true as const }
    })
  )

  /**
   * 测试连接 + 拉模型列表（设置页的"测试连接"按钮）。
   *
   * 返回模型列表而不只是 true/false：
   *   设置页要用它填充下拉框，顺便验证 key 是否真的可用。
   *   docs/06 §0 强调别硬编码模型名 —— 这里就是获取真实列表的入口。
   */
  ipcMain.handle('settings:testKey', (_e, override?: { baseUrl?: string; apiKey?: string }) =>
    toResult(async () => {
      const cfg = getPublicLlmConfig()
      const baseUrl = override?.baseUrl ?? cfg.baseUrl
      // 允许用户测试"还没保存"的 key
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
