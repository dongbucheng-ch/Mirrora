/**
 * asr-local 子进程封装。
 *
 * ── 协议（从 native/apple-speech/main.swift 读出来的，不是猜的）────────
 *   启动后第一行必须是：
 *     {"type":"init","locale":"zh_CN"}
 *   → 回 {"type":"status","message":"starting"}（可能还有 asset-download）
 *   → 回 {"type":"ready","locale":"zh-CN","format":"int16@16000","sampleRate":16000}
 *
 *   之后每行一条音频：
 *     {"type":"audio","pcm":"<base64 Int16LE>","sampleRate":16000}
 *   → 可能回 {"type":"transcript","text":"...","isFinal":true|false}
 *
 *   结束当前会话（切题、避免上下文串）：
 *     {"type":"flush"}
 *
 *   退出：
 *     {"type":"stop"}
 *   → 回 {"type":"stopped"}
 *
 * ── 为什么必须等 ready 才能发音频 ─────────────────────────────
 *   main.swift 里 init 之后要跑 AssetInventory 检查 + prepareToAnalyze。
 *   首次可能要下载模型（几秒到几十秒）。提前发音频会被当成非法消息，
 *   进程直接 throw 退出（main.swift:274）。
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { IS_DEV } from '../env'
import { sliceReplayedText } from './asr-slice'

export type AsrPhase = 'starting' | 'asset-download' | 'ready' | 'failed'

export interface AsrEvents {
  onPhase?: (phase: AsrPhase, message?: string) => void
  onReady?: (info: { locale: string; format: string; sampleRate: number }) => void
  /** partial = 还在说；final = 这一段定稿 */
  onTranscript?: (text: string, isFinal: boolean) => void
  onError?: (message: string) => void
}

/** stopAndFlush 的返回：最终文本 + 本轮接收音频字节数（排查吞字用） */
export interface FlushResult {
  text: string
  /** 本轮 pushPcm 累计收到的 PCM 字节数 */
  receivedBytes: number
}

/**
 * 找 asr-local 可执行文件。
 *
 * 三种位置，按优先级：
 *   ① MIRRORA_ASR_PATH 环境变量（调试时指定）
 *   ② 打包后：process.resourcesPath
 *   ③ 开发期：仓库根的 resources/
 *
 * 为什么不只用 app.getAppPath()：
 *   开发期它指向 .dev-app/.../app.asar，那里没有 resources/。
 *   必须回退到仓库根（与 engine/client.ts 的 findRepoRoot 同一套逻辑）。
 */
function asrBinaryPath(): string | null {
  const override = process.env['MIRRORA_ASR_PATH']
  if (override && existsSync(override)) return override

  if (!IS_DEV) {
    const packed = join(process.resourcesPath, 'asr-local')
    if (existsSync(packed)) return packed
  }

  let dir = app.getAppPath()
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, 'resources', 'asr-local')
    if (existsSync(candidate)) return candidate
    const parent = join(dir, '..')
    if (parent === dir) break
    dir = parent
  }

  return null
}

let child: ChildProcessWithoutNullStreams | null = null
let buffer = ''
let events: AsrEvents = {}
let ready = false
let readyWaiter: { resolve: () => void; reject: (e: Error) => void } | null = null

/**
 * 最新识别文本。
 *
 * ── 为什么不能只认 isFinal（踩过的坑）──────────────────────
 *   apple-speech 用的是 SpeechTranscriber 的 .progressiveTranscription 预设，
 *   实测这个预设**只产生 isFinal=false 的增量结果，从不给 final**。
 *   用 macOS say 生成的 5.4 秒中文语音跑了一遍：
 *     送音频 → 一路 partial（"我叫张三" → "我叫张三做了" → ...）
 *     flush  → 无输出
 *     stop   → 仍然 isFinal=false
 *
 *   如果只等 isFinal，lastFinalText 永远为空，用户说完话什么都拿不到。
 *   所以这里记录**最新的无论是否 final 的文本**，flush 后取它。
 */

/**
 * 已定稿的语音段（isFinal=true 的那些）。
 *
 * ── 为什么必须累积（踩过的坑）──────────────────────────────
 *   Apple 的 SpeechTranscriber 在检测到"一句话结束"（通常是静音）时
 *   会发一条 isFinal=true 的 transcript，然后**从零开始**下一句。
 *
 *   实测一段 56 秒的连续说话，产生了 5 条 final：
 *     final[0]: "面试官你好，我叫马志东…两年全战。面试馆你好就我最近的一个"
 *     final[1]: "呃 AI网关项目吧。他呃我负责过其中的一个视频生成计下…"
 *     final[2]: "原本我们通过这个 New API做二次开发是为了…"
 *   每条都是**独立段落**，不是累积全文。
 *
 *   原代码 latestText = text 每次都覆盖，结果 56 秒只剩最后 4 个字。
 */
/**
 * 上一轮结束时 ASR 累计的全部文本（历史重放的前缀）。
 *
 * ── 为什么需要（这是"上次文本跑到这次"的根因）────────────────
 *   Apple 的 SpeechAnalyzer 在 flush 后新建 session 时，
 *   **内部音频时间轴不清零**，新 session 会重放全部历史文本。
 *
 *   实测（两段不同音频，各 33 / 22 字）：
 *     R1 原始 → 33 字: "面试官你好…两年全展"
 *     R2 原始 → 55 字: "面试官你好…两年全展。我在做视频计费…"
 *                       └──── 前 33 字是 R1 的 ────┘
 *
 *   验证过三条路全部无效：
 *     · flush 后等 0.3-2.0s   → 仍泄漏（R2 恒 55 字）
 *     · flush 前灌静音冲刷     → 1s 以下无效，2s 偶尔有效
 *     · 每轮重启子进程         → 有效，但 init 要 8 秒，不可接受
 *
 *   唯一可靠的解法：客户端记住上一轮的累计文本，下一轮把前缀切掉。
 *   因为 ASR 的累积是**原样拼接**，所以优先按文本匹配切（见
 *   asr-slice.ts），长度只作兜底 —— 长度基准一旦对不上就切错。
 */
let prevHistoryText = ''
/** prevHistoryText 的长度，文本匹配失败时的长度兜底 */
let prevRoundLen = 0

/**
 * 本轮收到的音频字节数。
 * 用于排查"吞字"：如果一段 7 秒的话只收到 6.5 秒的音频，
 * 问题在采集侧；如果字节数对得上但字数不够，问题在 ASR。
 */
let roundBytes = 0

let committedFinals: string[] = []

/** 当前正在说的那一段（isFinal=false 的累积文本，每次都是全文） */
let currentPartial = ''

/**
 * 本轮出现过的最长累积文本（含 partial 历史峰值）。
 *
 * ── 为什么需要（吞字兜底）────────────────────────────────
 *   Apple 的 partial 是累积全文，过程中会先长后短：
 *   比如先识别出"…两年全栈做过 AI 网关"（长但有个别错字），
 *   后续修正时把后半句整体丢掉变成"…两年全栈"（短但全对）。
 *
 *   只取最后状态会丢掉整句话。这里记下历史峰值，flush 时取更长的。
 *
 *   对本项目（识别结果交给 LLM 评分，不是逐字转写），
 *   "字多但个别错"比"字少但全对"价值高 —— LLM 能纠正错字，
 *   但补不出丢失的整句话。
 */
let bestText = ''

/**
 * 启动子进程并发送 init。
 *
 * 为什么要等 ready 才 resolve：
 *   调用方拿到 promise 之后就会开始灌音频。此时若 SpeechAnalyzer 未就绪，
 *   音频会被当成非法消息导致进程退出。
 */
export async function start(locale = 'zh_CN', evts: AsrEvents = {}): Promise<void> {
  // 与 tts.start 同样的教训：合并而不是覆盖。
  // 启动预热只注册 onPhase/onError，实时字幕的 onTranscript 是
  // 渲染层请求预热时才注册的，覆盖写会让字幕永远收不到。
  events = { ...events, ...evts }
  if (child) return

  const bin = asrBinaryPath()
  if (!bin) {
    throw new Error('找不到 asr-local 可执行文件（resources/asr-local）')
  }

  events = evts
  ready = false
  committedFinals = []
  currentPartial = ''
  bestText = ''
  buffer = ''

  const proc = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'] })
  child = proc

  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (chunk: string) => {
    buffer += chunk
    let idx: number
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim()
      buffer = buffer.slice(idx + 1)
      if (line) handleLine(line)
    }
  })

  proc.stderr.setEncoding('utf8')
  proc.stderr.on('data', (chunk: string) => {
    for (const line of chunk.split('\n')) {
      if (line.trim()) console.warn('[asr]', line.trim())
    }
  })

  proc.on('error', (err) => {
    child = null
    ready = false
    events.onError?.(err.message)
    readyWaiter?.reject(new Error(`asr-local 进程错误：${err.message}`))
    readyWaiter = null
  })

  proc.on('exit', (code, signal) => {
    child = null
    ready = false
    readyWaiter?.reject(new Error(`asr-local 退出（code=${code} signal=${signal}）`))
    readyWaiter = null
  })

  write({ type: 'init', locale })
  events.onPhase?.('starting')

  await new Promise<void>((resolve, reject) => {
    readyWaiter = { resolve, reject }
    // 首次可能要下载语言模型，给足 90 秒
    setTimeout(() => {
      if (readyWaiter) {
        readyWaiter = null
        reject(new Error('asr-local 初始化超时（90s），可能语言模型未安装'))
      }
    }, 90_000)
  })
}

function handleLine(line: string): void {
  let msg: Record<string, unknown>
  try {
    msg = JSON.parse(line) as Record<string, unknown>
  } catch {
    console.warn('[asr] 非 JSON 输出', line.slice(0, 120))
    return
  }

  const type = msg.type

  if (type === 'status') {
    const phase = String(msg.phase ?? 'starting') as AsrPhase
    events.onPhase?.(phase, msg.message ? String(msg.message) : undefined)
    return
  }

  if (type === 'ready') {
    ready = true
    events.onPhase?.('ready')
    events.onReady?.({
      locale: String(msg.locale ?? ''),
      format: String(msg.format ?? ''),
      sampleRate: Number(msg.sampleRate ?? 0)
    })
    readyWaiter?.resolve()
    readyWaiter = null
    return
  }

  if (type === 'transcript') {
    // flush 期间（epoch 已推进但可能还有旧 session 的 final 在路上）
    // 这里不做拦截 —— 拦截会在 stopAndFlush 重置后造成新一轮污染，
    // 由 stopAndFlush 自己控制"何时重置"。
    const text = String(msg.text ?? '')
    const isFinal = Boolean(msg.isFinal)
    // 历史峰值：partial 先长后短的场景下保住更全的版本（见 bestText 注释）
    if (text.length > bestText.length) bestText = text
    if (isFinal) {
      console.log(
        '[asr] 收到 final 段 +' +
          text.length +
          '字 (累计 ' +
          (committedFinals.join('').length + text.length) +
          '字)'
      )
      appendFinal(text)
      currentPartial = ''
    } else {
      // 当前段的累积全文，直接覆盖（partial 本身就是累积的）
      currentPartial = text
    }
    events.onTranscript?.(text, isFinal)
    return
  }

  if (type === 'error') {
    const message = String(msg.message ?? '未知错误')
    console.log('[asr] ERROR:', message)
    events.onPhase?.('failed', message)
    events.onError?.(message)
    readyWaiter?.reject(new Error(message))
    readyWaiter = null
    return
  }
}

function write(obj: Record<string, unknown>): void {
  if (!child?.stdin.writable) return
  child.stdin.write(JSON.stringify(obj) + '\n')
}

/**
 * 送一段 PCM（Int16LE mono）。
 *
 * 为什么要分块：
 *   main.swift:251 有 `line.utf8.count < 2_000_000` 的硬限制。
 *   base64 后体积 ×1.33，所以原始 PCM 控制在 512KB 以内（约 16 秒）。
 */
/**
 * 追加一段 final，自动处理"重发/覆盖"三种情况。
 *
 * ── 为什么不能简单 push ──────────────────────────────────
 *   实测同一次说话会产生多版本 final：
 *     "…两年全山"  （partial 时的错版）
 *     "…两年全战"  （finalize 后的对版）
 *     "…两年全战面试试好叫马志东"（又混进了下一段）
 *   简单 push 会在界面上显示三遍同样的内容。
 *
 * ── 三种情况 ─────────────────────────────────────────────
 *   ① 新 text 以已累积内容开头 → 它是「重发的完整版」，直接替换
 *   ② 已累积内容以新 text 结尾 / 包含它 → 重复，忽略
 *   ③ 最后一个 final 被新 text 包含 → 用新 text 覆盖它
 *   ④ 都不满足 → 正常追加
 */
function appendFinal(text: string): void {
  if (!text) return

  const joined = committedFinals.join('')

  // 空累积 → 直接追加
  if (!joined) {
    committedFinals.push(text)
    return
  }

  // ① 新 text 包含全部已累积 → 重发的完整版，替换
  if (text.startsWith(joined)) {
    committedFinals = [text]
    return
  }

  // ② 已累积包含新 text → 后者是旧版本，忽略
  if (joined.includes(text)) return

  /*
   * ③ 相似度判定：解决"同一句话被识别出多个版本"。
   *
   * ── 为什么精确匹配不够（实测）─────────────────────────────
   *   Apple 的 finalize 会重放缓冲音频，产生多个版本：
   *     "…两年全山"                       ← partial 时的错版
   *     "…两年全战，面试管你好我叫马志东"  ← finalize 后的版本
   *     "…两年"                           ← 截断版
   *   三者互不包含（"全山" vs "全战" vs 截断），
   *   精确包含判断全部失效，于是被当成三段独立内容拼起来 ——
   *   界面上就是同一句话重复三遍。
   *
   * ── 判据：最长公共子序列占比 ────────────────────────────
   *   如果新 text 与已累积的相似度 > 60%，认为它在重述同一段，
   *   保留更长的那个（信息更全）。
   */
  const sim = similarity(joined, text)
  if (sim > 0.6) {
    /*
     * 相似 → 同一段的重述，保留信息更全的版本。
     *
     * 判据优先级：
     *   1. 更长的优先（截断版一定更短）
     *   2. 等长时保留**新的**（后到的通常是 finalize 后才定的版本，
     *      比 streaming 中的 partial 更准 —— 实测"全山"→"全战"就是这种）
     */
    if (text.length >= joined.length) {
      committedFinals = [text]
    }
    return
  }

  // ④ 覆盖最后一个 final（新 text 包含上一段但扩展了）
  const last = committedFinals[committedFinals.length - 1]
  if (last && text.includes(last)) {
    committedFinals[committedFinals.length - 1] = text
    return
  }

  // ⑤ 正常追加
  committedFinals.push(text)
}

/**
 * 两段文本的相似度（0-1），用「最长公共子序列长度 / 较长者长度」。
 *
 * 为什么不用 Levenshtein：ASR 的错字是替换/截断，LCS 对"前缀相同、后缀被截断"
 * 这种情况判得更准（Levenshtein 会因长度差产生大距离）。
 */
function similarity(a: string, b: string): number {
  if (!a || !b) return 0
  const longer = a.length >= b.length ? a : b
  const shorter = a.length >= b.length ? b : a

  // 动态规划求 LCS，滚动数组省内存
  let prev = new Array(shorter.length + 1).fill(0)
  for (let i = 1; i <= longer.length; i++) {
    const cur = new Array(shorter.length + 1).fill(0)
    for (let j = 1; j <= shorter.length; j++) {
      cur[j] = longer[i - 1] === shorter[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1])
    }
    prev = cur
  }
  return prev[shorter.length] / longer.length
}

/** 当前完整文本 = 所有已定稿段落 + 正在说的这段 */
function fullText(): string {
  return committedFinals.join('') + currentPartial
}

export function pushPcm(pcm: Buffer, sampleRate = 16000): void {
  if (!ready || !child) {
    return
  }
  roundBytes += pcm.length
  const MAX_CHUNK = 512 * 1024
  for (let i = 0; i < pcm.length; i += MAX_CHUNK) {
    const slice = pcm.subarray(i, i + MAX_CHUNK)
    write({ type: 'audio', pcm: slice.toString('base64'), sampleRate })
  }
}

/**
 * 结束当前识别会话并返回最终文本。
 *
 * 为什么要 flush 而不是直接停（main.swift:257-269）：
 *   flush 会 finalize 当前 analyzer 并开新的。
 *   这样下一题不会带着上一题的识别上下文（SpeechAnalyzer 是流式的）。
 *
 * 为什么等 400ms：
 *   flush 之后 Apple 需要把剩余音频跑完才给最终 result。太短会丢最后一句。
 */
/**
 * 结束当前识别会话并返回文本。
 *
 * ── 实际做法（与最初的设想不同）──────────────────────────
 *   最初想"flush 后等 final"，但实测 Apple 的 progressiveTranscription
 *   从不发 isFinal=true。所以流程改成：
 *     ① 记下 flush 前的 latestText
 *     ② 发 flush（让 analyzer 收尾，把剩余音频跑完）
 *     ③ 轮询等 latestText 变长（说明又来了一段增量），最多 1.2 秒
 *     ④ 返回此刻的 latestText
 *
 *   为什么还要等：
 *     送完音频到 flush 之间有个窗口期，最后半句可能还在管线里。
 *     不等的话会丢尾音（实测会丢"服务"两个字）。
 *
 *   为什么 1.2 秒而不是 3 秒：
 *     轮询到文本不再变长就提前返回。1.2 秒是"文本停止增长"的上限，
 *     不是必须等满。
 */
export async function stopAndFlush(): Promise<FlushResult> {
  if (!ready || !child) {
    return { text: fullText(), receivedBytes: roundBytes }
  }

  /*
   * 发 flush，等 finalize 完成，再取文本并重置。
   *
   * ── 为什么必须等更久（实测踩坑）─────────────────────────
   *   main.swift 的 flush 做三步：
   *     ① continuation.finish()
   *     ② finalizeAndFinishThroughEndOfInput()  ← 重放缓冲，可能持续几百毫秒
   *     ③ startSession()                       ← 开新 session
   *
   *   原来只等 400ms（4×100），而 ② 在处理长音频时可能超过这个时间。
   *   后果：reset 之后到达的 final 被算进**下一次回答** ——
   *   表现为"上次说的话跑到这题上"，界面上看到两段内容拼在一起。
   *
   * ── 现在的策略 ──────────────────────────────────────────
   *   a. 等「内容连续 400ms 无变化」（不是固定 400ms 总时长）
   *      这样长音频会给足时间，短音频也不会白等
   *   b. 总上限 1.5 秒，避免异常时卡死
   *   c. 重置放在 return 之前，且只重置本轮的累积
   */
  write({ type: 'flush' })

  const startedAt = Date.now()
  let stable = 0
  let prev = fullText()

  /*
   * 稳定窗口：内容连续 400ms 无变化，且至少已等 800ms。
   *
   * ── 为什么加「至少 800ms」─────────────────────────────
   *   只按稳定性判断会在 400ms 就收工，而 flush 的 finalize 重放
   *   （main.swift 的 finalizeAndFinishThroughEndOfInput）在长音频下
   *   可能持续更久。提前收工的后果：reset 之后到达的 final 被算进
   *   下一次回答 —— 「上次说的话跑到这题上」。
   *   800ms 覆盖 finalize 重放的典型时长；多等的成本（每轮约 400ms）
   *   远小于串音的成本。上限 2.5s 防异常卡死。
   */
  while (Date.now() - startedAt < 2500) {
    await new Promise((r) => setTimeout(r, 100))
    const now = fullText()
    if (now !== prev) {
      prev = now
      stable = 0
    } else {
      stable += 1
      if (stable >= 4 && Date.now() - startedAt >= 800) break
    }
  }

  /*
   * ASR 累计的全部文本（含历史重放）。
   *
   * 这就是下一轮会原样重放的前缀，必须在 bestText 兜底之前取：
   * bestText 是 partial 的历史峰值，可能比 ASR 定稿的文本长，
   * 用它的长度当切前缀的基准会切错 —— 两种表现：
   *   · 本轮答案较长 → 切掉答案开头（吞字）
   *   · 本轮答案较短 → 切不动，上一轮原文拼在开头（拼接）
   */
  const accumulated = fullText()

  /*
   * 吞字兜底：partial 先长后短时，用历史峰值替换当前值。
   *
   * 实测 partial 会出现"先识别出完整句子、后续修正反而丢尾"的情况。
   * 只在峰值确实更长时采用。返回给界面的用峰值版（字多更有价值），
   * 但切前缀的基准仍然是 accumulated（ASR 实际保留的文本）。
   */
  let raw = accumulated
  if (bestText.length > raw.length) {
    console.log('[asr] bestText 兜底：当前 ' + raw.length + ' 字 → 峰值 ' + bestText.length + ' 字')
    raw = bestText
  }

  /*
   * 切掉历史前缀（上一轮结束时的累计文本）。
   *
   * 优先文本匹配：重放是原样拼接，命中就精确切掉；
   * 匹配不上（ASR 没重放 / 文本被改写）再退回长度切分。
   * 切完为空白说明本轮没有新增内容 —— 返回空串让界面走"没听清"，
   * 不能返回 raw，那会把上一轮原文当本轮答案提交。
   */
  const sliced = sliceReplayedText(raw, prevHistoryText, prevRoundLen)
  const result = sliced.trim() ? sliced : ''

  const savedRoundBytes = roundBytes
  const seconds = (savedRoundBytes / 2 / 16000).toFixed(2)
  console.log(
    '[asr] flush | 音频 ' +
      seconds +
      's(' +
      savedRoundBytes +
      'B) → 原始 ' +
      raw.length +
      '字 - 前缀 ' +
      prevHistoryText.length +
      ' = ' +
      result.length +
      '字' +
      ' | 分段 ' +
      committedFinals.length +
      ' | 耗时 ' +
      (Date.now() - startedAt) +
      'ms'
  )
  roundBytes = 0

  // 记录本轮结束时的累计文本与长度，供下一轮切前缀
  prevHistoryText = accumulated
  prevRoundLen = accumulated.length

  // 重置本轮的累积
  committedFinals = []
  currentPartial = ''
  bestText = ''
  return { text: result, receivedBytes: savedRoundBytes }
}

/** 彻底关闭子进程。应用退出时调用。 */
export function shutdown(): void {
  if (!child) return
  write({ type: 'stop' })
  const proc = child
  child = null
  ready = false
  setTimeout(() => {
    if (!proc.killed) proc.kill('SIGTERM')
  }, 1500)
}

export function isReady(): boolean {
  return ready
}
