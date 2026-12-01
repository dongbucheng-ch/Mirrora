import { app, ipcMain } from 'electron'
import {
  clearApiKey,
  getPublicLlmConfig,
  loadLlmConfig,
  saveLlmConfig,
  type LlmRuntimeConfig
} from '../llm/config-store'
import { listModels } from '../llm/deepseek'
import { toResult } from './result'
import {
  loadInterviewSettings,
  saveInterviewSettings,
  type InterviewSettings
} from '../llm/interview-settings'
import { setInterviewFlags } from '../interview/flags'

function settingsDir(): string {
  return app.getPath('userData')
}

function applyInterviewSettings(): InterviewSettings {
  const settings = loadInterviewSettings(settingsDir())
  setInterviewFlags(settings)
  return settings
}

export function registerLlmIpc(): void {
  loadLlmConfig()
  applyInterviewSettings()

  ipcMain.handle('settings:getLlm', () => toResult(() => getPublicLlmConfig()))

  ipcMain.handle('settings:setLlm', (_e, patch: Partial<LlmRuntimeConfig>) =>
    toResult(() => {
      saveLlmConfig(patch)
      return getPublicLlmConfig()
    })
  )

  ipcMain.handle('settings:getInterview', () => toResult(() => applyInterviewSettings()))

  ipcMain.handle('settings:setInterview', (_e, patch: Partial<InterviewSettings>) =>
    toResult(() => {
      const saved = saveInterviewSettings(settingsDir(), patch)
      setInterviewFlags(saved)
      return saved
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
