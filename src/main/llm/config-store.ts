/**
 * 主进程侧的 LLM 配置存储。
 *
 * ── 为什么 key 必须存在 main ────────────────────────────────
 *   LLM 调用发生在 main（docs/09 §3），渲染层只是 UI。
 *   如果每次调用都让渲染层把 key 传下来，等于把密钥多暴露一个面，
 *   而且每个 IPC 请求都得带一遍。
 *
 * ── 为什么要 safeStorage 而不是明文写文件 ───────────────────
 *   docs/01 §5 约束 5：「密钥与数据不进 git」；
 *   docs/03 §2 明确「settings:get 永不返回 apiKey」。
 *   Electron 的 safeStorage 在 macOS 上走 Keychain，
 *   是这台机器上唯一"不用自己造加密"的合规做法。
 *
 * ── 为什么拿不到 safeStorage 就降级为内存 ──────────────────
 *   某些 Linux 环境没有可用的 keyring，survivesRestart 为 false。
 *   这种情况下宁可"每次启动重填 key"，也不要写明文文件。
 */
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

/** 内存副本。读配置永远走这里，不碰磁盘。 */
let current: LlmRuntimeConfig = { ...DEFAULTS }

/** 加密后的 key 落盘位置。只有 safeStorage 可用时才写。 */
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

/**
 * 启动时加载。没有可用的 key 也照常返回（apiKey 为空），
 * 让界面能正常打开并提示用户去设置页填。
 */
export function loadLlmConfig(): LlmRuntimeConfig {
  // 明文配置文件（baseUrl / 模型名，不含 key）—— 这些不敏感
  const cfgFile = join(app.getPath('userData'), 'llm-config.json')
  if (existsSync(cfgFile)) {
    try {
      const parsed = JSON.parse(readFileSync(cfgFile, 'utf8')) as Partial<LlmRuntimeConfig>
      current = { ...current, ...parsed, apiKey: '' }
    } catch {
      /* 坏文件忽略，用默认值 */
    }
  }

  // 加密的 key
  if (canEncrypt() && existsSync(keyFile())) {
    try {
      const encrypted = readFileSync(keyFile())
      current.apiKey = safeStorage.decryptString(encrypted)
    } catch {
      // 解密失败（换机器 / Keychain 权限变了）→ 当作没配，让用户重填
      console.warn('[llm] 解密 API Key 失败，需要重新填写')
    }
  }

  return current
}

/**
 * 更新配置。apiKey 传空字符串表示"不修改"，避免渲染层每次保存
 * 都把一个占位符写回去（那样会把真 key 覆盖成空）。
 */
export function saveLlmConfig(patch: Partial<LlmRuntimeConfig>): LlmRuntimeConfig {
  const nextKey = patch.apiKey

  current = {
    ...current,
    ...patch,
    // 显式忽略 apiKey 的合并，下面单独处理
    apiKey: current.apiKey
  }

  // 只有明确传了非空 key 才更新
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

  // 非敏感配置写明文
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

/** 供 LLM 调用：拿当前配置（含明文 key，只在 main 内部流转） */
export function getLlmConfig(): LlmRuntimeConfig {
  return current
}

/** 供 settings:get：永不回传 key，只回传"有没有" */
export function getPublicLlmConfig(): Omit<LlmRuntimeConfig, 'apiKey'> & { hasApiKey: boolean } {
  const { apiKey, ...rest } = current
  return { ...rest, hasApiKey: apiKey.length > 0 }
}

/** 清空 key（设置页的"删除 Key"按钮） */
export function clearApiKey(): void {
  current.apiKey = ''
  try {
    if (existsSync(keyFile())) unlinkSync(keyFile())
  } catch {
    /* 忽略 */
  }
}
