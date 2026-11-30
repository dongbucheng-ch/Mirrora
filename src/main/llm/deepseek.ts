/**
 * DeepSeek 客户端（OpenAI 兼容接口）。
 *
 * ── 为什么在 TS main 而不是 Python（docs/09 §3）──────────────
 *   流式 delta 要一路推到 renderer；重试/退避/usage 统计只应有一处实现。
 *   Python 侧只做确定性计算，一个网络请求都不发。
 *
 * ── 为什么手写而不是引 SDK
 *   docs/06 §0 的信息量很小：一个 POST /chat/completions + 可选 response_format。
 *   引 @ai-sdk 或 openai 包会带来几十 KB 和一个额外的升级面，
 *   而我们只需要 fetch + JSON.parse。
 *
 * ── 关于"思考模式"（docs/06 §0）
 *   出题用 deepseek-flash + thinking=disabled（面试官不能思考 8 秒）
 *   评分用 deepseek-v4-pro + thinking=high（较真）
 *   注意：思考模式下 temperature / presence_penalty 不生效（传了不报错）。
 */

/* ============================================================
   配置
   ============================================================ */

export interface LlmConfig {
  baseUrl: string
  apiKey: string
  model: string
  thinking: 'disabled' | 'low' | 'high' | 'max'
  jsonMode: boolean
  temperature?: number
  maxTokens?: number
  /** 单次请求超时，默认 60s */
  timeoutMs?: number
}

const DEFAULT_BASE_URL = 'https://api.deepseek.com'

/* ============================================================
   错误
   ============================================================ */

export class LlmError extends Error {
  readonly code: string
  /** HTTP 状态码，非 HTTP 错误时为 undefined */
  readonly status?: number
  /** 是否值得重试（429 / 5xx / 超时 / 网络错误）*/
  readonly retryable: boolean

  constructor(code: string, message: string, opts: { status?: number; retryable?: boolean } = {}) {
    super(message)
    this.name = 'LlmError'
    this.code = code
    this.status = opts.status
    this.retryable = opts.retryable ?? false
  }
}

/* ============================================================
   核心请求
   ============================================================ */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatResult {
  content: string
  /** 思考模式下模型返回的思维链，评分时可用于排查 */
  reasoning?: string
  usage: { inputTokens: number; outputTokens: number; totalTokens: number }
}

/** 重试参数。总耗时上限约 0.3 + 0.9 + 2.7 ≈ 4 秒，用户可接受。 */
const RETRY_DELAYS_MS = [300, 900, 2700]

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * 组装请求体。chat / chatStream 共用，避免两条路径的参数漂移
 * （曾经出现过流式忘记带 thinking 字段、模型直接开始"思考"的情况）。
 */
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

  // 思考模式：thinking.type 与 reasoning_effort 是 DeepSeek 的扩展字段
  if (cfg.thinking === 'disabled') {
    body.thinking = { type: 'disabled' }
  } else {
    body.thinking = { type: 'enabled' }
    body.reasoning_effort = cfg.thinking
  }

  // 思考模式下这两个参数不生效，传了也无害；为了让非思考模式的行为可预期，
  // 只在明确关闭思考时才带上 temperature。
  if (cfg.thinking === 'disabled' && cfg.temperature !== undefined) {
    body.temperature = cfg.temperature
  }

  if (cfg.maxTokens) body.max_tokens = cfg.maxTokens

  // json_object 要求提示词里出现 "json" 字样（docs/06 §0），
  // 我们的模板都写了"只输出 JSON"，所以这里是安全的。
  if (cfg.jsonMode) body.response_format = { type: 'json_object' }

  return body
}

/**
 * 把非 2xx 的响应翻译成 LlmError。两条路径（普通/流式）共用。
 */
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

/**
 * 发一次对话请求（带重试）。
 *
 * 关于重试的边界：
 *   只重试「可能自己好」的错误 —— 429 限流、5xx、超时、网络断开。
 *   401/403（Key 无效）、400（请求格式错）重试一万次也一样，
 *   立即抛出，让上层给用户明确提示。
 */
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
    // AbortError / ECONNREFUSED / DNS 失败都归到这里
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

/* ============================================================
   流式请求
   ============================================================ */

export interface ChatStreamOptions {
  /** 上层取消（换题、用户抢话） */
  signal?: AbortSignal
  /** 整条流的总超时，默认 120s —— 出题文本短，给足余量 */
  timeoutMs?: number
}

/**
 * 流式对话：每收到一段 delta 就回调一次，全部结束后返回完整结果。
 *
 * ── 为什么不做重试 ─────────────────────────────────────────
 *   普通 chat() 可以整条重试，因为还没有任何副作用。流式不行：
 *   已经吐出去的字已经被调用方拿去合成了，重来会导致同一句话念两遍。
 *   失败就让调用方决定（通常是整段重来一次，代价是这一题晚出声）。
 *
 * ── 为什么按 "
" 切而不是找 "

" ───────────────────────
 *   SSE 规范用空行分隔事件，但 OpenAI 兼容实现的 data 行本身就是
 *   完整的 JSON，不需要多行拼接。按单行切更宽容：万一上游少发一个
 *   空行，也不会把两条事件粘在一起解析失败。
 */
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
    throw new LlmError(isAbort ? 'TIMEOUT' : 'NETWORK', isAbort ? '请求超时' : `网络错误：${String(err)}`, {
      retryable: true
    })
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

        // 空行 / 注释行 / 非 data 行（event:、id:）都跳过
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
          // 上游偶尔发心跳或半截 JSON：丢掉这一段，不影响后续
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

/* ============================================================
   JSON 解析
   ============================================================ */

/**
 * 从模型输出里解析 JSON。
 *
 * 为什么不能直接 JSON.parse：
 *   即使开了 json_object，模型偶尔还是会包一层 ```json 围栏，
 *   或者在 JSON 前后加一句解释。直接 parse 会崩，而崩溃的代价是
 *   整道题评分失败（要等重试）。
 *
 * 为什么不在这里重试：
 *   重试策略属于调用方（比如评分失败后要带上"上次输出不合格"的提示再问一次，
 *   见 docs/06 §6 的降级重试）。这里只负责"尽力解析"。
 */
export function parseJson<T>(content: string): T {
  const trimmed = content.trim()

  // 1. 直接试
  try {
    return JSON.parse(trimmed) as T
  } catch {
    /* 继续 */
  }

  // 2. 去掉 Markdown 围栏
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fence) {
    try {
      return JSON.parse(fence[1].trim()) as T
    } catch {
      /* 继续 */
    }
  }

  // 3. 截取第一个 { 到最后一个 }（或 [ ... ]）
  const firstBrace = trimmed.indexOf('{')
  const lastBrace = trimmed.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T
    } catch {
      /* 继续 */
    }
  }

  const firstBracket = trimmed.indexOf('[')
  const lastBracket = trimmed.lastIndexOf(']')
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    try {
      return JSON.parse(trimmed.slice(firstBracket, lastBracket + 1)) as T
    } catch {
      /* 继续 */
    }
  }

  throw new LlmError('MODEL_OUTPUT_INVALID', `模型没有返回合法 JSON：${trimmed.slice(0, 120)}`)
}

/* ============================================================
   模型列表
   ============================================================ */

/**
 * 拉可用模型列表（docs/06 §0「别把模型名硬编码」）。
 *
 * 为什么需要：DeepSeek 改过模型名（deepseek-chat → deepseek-flash）。
 * 硬编码的话，官方一改名整个应用就不可用。
 *
 * 失败时不抛 —— 返回空数组，调用方降级到默认值。
 * 这个调用发生在设置页"测试连接"和启动自检，不该阻断主流程。
 */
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
