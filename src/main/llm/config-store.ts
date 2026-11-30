import { safeStorage } from 'electron'
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

export interface LlmRuntimeConfig {
  baseUrl: string
  apiKey: string
  modelChat: string
  modelScore: string
  thinkingChat: 'disabled' | 'low' | 'high' | 'max'
  thinkingScore: 'disabled' | 'low' | 'high' | 'max'
}

const DEFAULTS: LlmRuntimeConfig = {
  baseUrl: 'https://api.deepseek.com',
  apiKey: '',
  modelChat: 'deepseek-flash',
  modelScore: 'deepseek-v4-pro',
  thinkingChat: 'disabled',
  thinkingScore: 'high'
}

let current: LlmRuntimeConfig = { ...DEFAULTS }

function keyFile(): string {
  return join(app.getPath('userData'), 'llm-key.bin')
}

function canEncrypt(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

export function loadLlmConfig(): LlmRuntimeConfig {
  const cfgFile = join(app.getPath('userData'), 'llm-config.json')
  if (existsSync(cfgFile)) {
    try {
      const parsed = JSON.parse(readFileSync(cfgFile, 'utf8')) as Partial<LlmRuntimeConfig>
      current = { ...current, ...parsed, apiKey: '' }
    } catch {}
  }

  if (canEncrypt() && existsSync(keyFile())) {
    try {
      const encrypted = readFileSync(keyFile())
      current.apiKey = safeStorage.decryptString(encrypted)
    } catch {
      console.warn('[llm] 解密 API Key 失败，需要重新填写')
    }
  }

  return current
}

export function saveLlmConfig(patch: Partial<LlmRuntimeConfig>): LlmRuntimeConfig {
  const nextKey = patch.apiKey

  current = {
    ...current,
    ...patch,
    apiKey: current.apiKey
  }

  if (typeof nextKey === 'string' && nextKey.length > 0) {
    current.apiKey = nextKey

    if (canEncrypt()) {
      try {
        writeFileSync(keyFile(), safeStorage.encryptString(nextKey))
      } catch (err) {
        console.warn('[llm] 保存 key 失败（仅本次会话有效）', String(err))
      }
    }
  }

  try {
    const cfgFile = join(app.getPath('userData'), 'llm-config.json')
    const { apiKey: _omit, ...safe } = current
    void _omit
    writeFileSync(cfgFile, JSON.stringify(safe, null, 2), 'utf8')
  } catch (err) {
    console.warn('[llm] 保存配置失败', String(err))
  }

  return current
}

export function getLlmConfig(): LlmRuntimeConfig {
  return current
}

export function getPublicLlmConfig(): Omit<LlmRuntimeConfig, 'apiKey'> & { hasApiKey: boolean } {
  const { apiKey, ...rest } = current
  return { ...rest, hasApiKey: apiKey.length > 0 }
}

export function clearApiKey(): void {
  current.apiKey = ''
  try {
    if (existsSync(keyFile())) unlinkSync(keyFile())
  } catch {}
}
