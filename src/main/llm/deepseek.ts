export interface LlmConfig {
  baseUrl: string
  apiKey: string
  model: string
  thinking: 'disabled' | 'low' | 'high' | 'max'
  jsonMode: boolean
  temperature?: number
  maxTokens?: number
  timeoutMs?: number
}

const DEFAULT_BASE_URL = 'https://api.deepseek.com'

export class LlmError extends Error {
  readonly code: string
  readonly status?: number
  readonly retryable: boolean

  constructor(code: string, message: string, opts: { status?: number; retryable?: boolean } = {}) {
    super(message)
    this.name = 'LlmError'
    this.code = code
    this.status = opts.status
    this.retryable = opts.retryable ?? false
  }
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatResult {
  content: string
  reasoning?: string
  usage: { inputTokens: number; outputTokens: number; totalTokens: number }
}

const RETRY_DELAYS_MS = [300, 900, 2700]

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function buildBody(
  cfg: LlmConfig,
  messages: ChatMessage[],
  stream: boolean
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: cfg.model,
    messages,
    stream
  }

  if (cfg.thinking === 'disabled') {
    body.thinking = { type: 'disabled' }
  } else {
    body.thinking = { type: 'enabled' }
    body.reasoning_effort = cfg.thinking
  }

  if (cfg.thinking === 'disabled' && cfg.temperature !== undefined) {
    body.temperature = cfg.temperature
  }

  if (cfg.maxTokens) body.max_tokens = cfg.maxTokens

  if (cfg.jsonMode) body.response_format = { type: 'json_object' }

  return body
}

async function throwHttpError(resp: Response): Promise<never> {
  const text = await resp.text().catch(() => '')

  if (resp.status === 401 || resp.status === 403) {
    throw new LlmError('AUTH_FAILED', `API Key 无效或已过期（${resp.status}）`, {
      status: resp.status
    })
  }
  if (resp.status === 429) {
    throw new LlmError('RATE_LIMITED', '请求过于频繁，稍后会自动重试', {
      status: resp.status,
      retryable: true
    })
  }
  if (resp.status >= 500) {
    throw new LlmError('SERVER_ERROR', `服务端错误（${resp.status}）`, {
      status: resp.status,
      retryable: true
    })
  }
  throw new LlmError('BAD_REQUEST', `请求被拒绝（${resp.status}）：${text.slice(0, 200)}`, {
    status: resp.status
  })
}

export async function chat(cfg: LlmConfig, messages: ChatMessage[]): Promise<ChatResult> {
  if (!cfg.apiKey) {
    throw new LlmError('NO_API_KEY', '还没有配置 DeepSeek API Key')
  }

  const url = `${(cfg.baseUrl || DEFAULT_BASE_URL).replace(/\/$/, '')}/chat/completions`

  const body = buildBody(cfg, messages, false)

  let lastErr: LlmError | null = null

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await requestOnce(url, cfg, body)
    } catch (err) {
      const e = err instanceof LlmError ? err : new LlmError('UNKNOWN', String(err))
      lastErr = e

      if (!e.retryable || attempt >= RETRY_DELAYS_MS.length) throw e

      console.warn(
        `[llm] ${e.code} 第 ${attempt + 1} 次失败，${RETRY_DELAYS_MS[attempt]}ms 后重试：${e.message}`
      )
      await sleep(RETRY_DELAYS_MS[attempt])
    }
  }

  throw lastErr ?? new LlmError('UNKNOWN', '未知错误')
}

async function requestOnce(
  url: string,
  cfg: LlmConfig,
  body: Record<string, unknown>
): Promise<ChatResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs ?? 60_000)

  let resp: Response
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`
      },
      body: JSON.stringify(body),
      signal: controller.signal
    })
  } catch (err) {
    const isAbort = (err as Error)?.name === 'AbortError'
    throw new LlmError(
      isAbort ? 'TIMEOUT' : 'NETWORK',
      isAbort ? '请求超时' : `网络错误：${String(err)}`,
      { retryable: true }
    )
  } finally {
    clearTimeout(timer)
  }

  if (!resp.ok) await throwHttpError(resp)

  const data = (await resp.json()) as {
    choices?: { message?: { content?: string; reasoning_content?: string } }[]
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
  }

  const content = data.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content) {
    throw new LlmError('MODEL_OUTPUT_INVALID', '模型返回了空内容', { retryable: true })
  }

  return {
    content,
    reasoning: data.choices?.[0]?.message?.reasoning_content,
    usage: {
      inputTokens: data.usage?.prompt_tokens ?? 0,
      outputTokens: data.usage?.completion_tokens ?? 0,
      totalTokens: data.usage?.total_tokens ?? 0
    }
  }
}

export interface ChatStreamOptions {
  signal?: AbortSignal
  timeoutMs?: number
}

export async function chatStream(
  cfg: LlmConfig,
  messages: ChatMessage[],
  onDelta: (delta: string) => void,
  opts: ChatStreamOptions = {}
): Promise<ChatResult> {
  if (!cfg.apiKey) {
    throw new LlmError('NO_API_KEY', '还没有配置 DeepSeek API Key')
  }

  const url = `${(cfg.baseUrl || DEFAULT_BASE_URL).replace(/\/$/, '')}/chat/completions`
  const body = buildBody(cfg, messages, true)

  const controller = new AbortController()
  const abortFromCaller = (): void => controller.abort()
  opts.signal?.addEventListener('abort', abortFromCaller, { once: true })
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 120_000)

  const cleanup = (): void => {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', abortFromCaller)
  }

  let resp: Response
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`
      },
      body: JSON.stringify(body),
      signal: controller.signal
    })
  } catch (err) {
    cleanup()
    if (opts.signal?.aborted) throw new LlmError('ABORTED', '请求已取消')
    const isAbort = (err as Error)?.name === 'AbortError'
    throw new LlmError(
      isAbort ? 'TIMEOUT' : 'NETWORK',
      isAbort ? '请求超时' : `网络错误：${String(err)}`,
      {
        retryable: true
      }
    )
  }

  if (!resp.ok || !resp.body) {
    cleanup()
    if (!resp.ok) await throwHttpError(resp)
    throw new LlmError('MODEL_OUTPUT_INVALID', '流式响应没有 body', { retryable: true })
  }

  const reader = resp.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let content = ''
  let reasoning = ''
  let usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 }

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })

      let nl = buf.indexOf('\n')
      while (nl >= 0) {
        const raw = buf.slice(0, nl).replace(/\r$/, '')
        buf = buf.slice(nl + 1)
        nl = buf.indexOf('\n')

        if (!raw || raw.startsWith(':')) continue
        if (!raw.startsWith('data:')) continue
        const payload = raw.slice(5).trim()
        if (!payload || payload === '[DONE]') continue

        let chunk: {
          choices?: {
            delta?: { content?: string; reasoning_content?: string }
            finish_reason?: string | null
          }[]
          usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
        }
        try {
          chunk = JSON.parse(payload)
        } catch {
          continue
        }

        const delta = chunk.choices?.[0]?.delta
        if (typeof delta?.content === 'string' && delta.content) {
          content += delta.content
          onDelta(delta.content)
        }
        if (typeof delta?.reasoning_content === 'string') {
          reasoning += delta.reasoning_content
        }
        if (chunk.usage) {
          usage = {
            inputTokens: chunk.usage.prompt_tokens ?? 0,
            outputTokens: chunk.usage.completion_tokens ?? 0,
            totalTokens: chunk.usage.total_tokens ?? 0
          }
        }
      }
    }
  } catch (err) {
    if (opts.signal?.aborted) throw new LlmError('ABORTED', '请求已取消')
    throw new LlmError('NETWORK', `流式读取中断：${String(err)}`, { retryable: true })
  } finally {
    cleanup()
    reader.releaseLock()
  }

  if (!content) {
    throw new LlmError('MODEL_OUTPUT_INVALID', '模型返回了空内容', { retryable: true })
  }

  return { content, reasoning: reasoning || undefined, usage }
}

export function parseJson<T>(content: string): T {
  const trimmed = content.trim()

  try {
    return JSON.parse(trimmed) as T
  } catch {}

  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fence) {
    try {
      return JSON.parse(fence[1].trim()) as T
    } catch {}
  }

  const firstBrace = trimmed.indexOf('{')
  const lastBrace = trimmed.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T
    } catch {}
  }

  const firstBracket = trimmed.indexOf('[')
  const lastBracket = trimmed.lastIndexOf(']')
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    try {
      return JSON.parse(trimmed.slice(firstBracket, lastBracket + 1)) as T
    } catch {}
  }

  throw new LlmError('MODEL_OUTPUT_INVALID', `模型没有返回合法 JSON：${trimmed.slice(0, 120)}`)
}

export async function listModels(cfg: Pick<LlmConfig, 'baseUrl' | 'apiKey'>): Promise<string[]> {
  if (!cfg.apiKey) return []

  const url = `${(cfg.baseUrl || DEFAULT_BASE_URL).replace(/\/$/, '')}/models`

  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${cfg.apiKey}` }
    })
    if (!resp.ok) return []

    const data = (await resp.json()) as { data?: { id?: string }[] }
    return (data.data ?? []).map((m) => m.id).filter((id): id is string => !!id)
  } catch {
    return []
  }
}
