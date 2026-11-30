/**
 * 面试官语音（TTS）—— 与 asr-local 同构的独立子进程。
 *
 * ── 职责分界 ────────────────────────────────────────────────
 *   resources/tts-local（Python）  合成音频，吐 int16 PCM 块
 *   本文件                        spawn / 协议 / 代（seq）管理 / 看门狗
 *   ipc/voice.ts                  把音频块广播给渲染层
 *   useVoicePlayer.ts（渲染层）     真正出声，播完 ack 回来
 *
 * ── 为什么合成在 main、播放却在 renderer ────────────────────
 *   main 进程没有 Web Audio（Electron 主进程不能播放声音，
 *   只能 spawn afplay 这类外部进程 —— 那样抢话要杀进程、调不了音量、
 *   也没法和候选人麦克风做闪避）。所以：
 *     合成留在 main（Python 子进程只能由 main 管）
 *     播放放在 renderer（AudioContext 在那儿）
 *   PCM 走 base64 IPC，32k/16bit 一秒 64KB，base64 后 85KB，
 *   一句话通常 < 3 秒，完全撑得住。
 *
 * ── seq 是什么 ─────────────────────────────────────────────
 *   每次 speak 分配一个递增 seq（"代"）。抢话时 interrupt() 把当前代作废，
 *   之后到达的旧代音频块在 main 与 renderer 两侧都被丢弃。
 *   没有这个代分离，抢话后还会听到上一句的尾巴（典型症状：
 *   用户已经开口了，耳机里又冒出来半句面试官的话）。
 */
import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const IS_DEV = !app.isPackaged

export interface TtsAudioChunk {
  seq: number
  turnId: string
  pcmBase64: string
  sampleRate: number
}

export interface TtsEvents {
  onAudio?: (chunk: TtsAudioChunk) => void
  /** 本段合成完毕（渲染层据此判断"队列放空即可 ack"） */
  onSynthDone?: (info: { turnId: string; seq: number }) => void
  onPhase?: (phase: 'loading' | 'ready' | 'failed', message?: string) => void
  onError?: (message: string) => void
}

function ttsScriptPath(): string | null {
  const override = process.env['MIRRORA_TTS_PATH']
  if (override && existsSync(override)) return override

  if (!IS_DEV) {
    const packed = join(process.resourcesPath, 'tts-local', 'main.py')
    if (existsSync(packed)) return packed
  }

  let dir = app.getAppPath()
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, 'resources', 'tts-local', 'main.py')
    if (existsSync(candidate)) return candidate
    const parent = join(dir, '..')
    if (parent === dir) break
    dir = parent
  }
  return null
}

/** 是否走 Docker 容器跑 TTS（MIRRORA_TTS_DOCKER=1/true/yes 时启用）。 */
function dockerEnabled(): boolean {
  const v = process.env['MIRRORA_TTS_DOCKER']
  return v === '1' || v === 'true' || v === 'yes'
}

function dockerImage(): string {
  return process.env['MIRRORA_TTS_DOCKER_IMAGE'] || 'gpt-sovits-arm64:latest'
}

function dockerGsvDir(): string {
  return (
    process.env['MIRRORA_TTS_DOCKER_GSV_DIR'] ||
    '/Users/dongbucheng/workspace/open-source/GPT-SoVITS'
  )
}

/** resources/tts-local 宿主目录（docker 模式要挂进容器）。 */
function ttsLocalDir(): string | null {
  const override = process.env['MIRRORA_TTS_DIR']
  if (override && existsSync(override)) return override
  let dir = app.getAppPath()
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, 'resources', 'tts-local')
    if (existsSync(candidate)) return candidate
    const parent = join(dir, '..')
    if (parent === dir) break
    dir = parent
  }
  return null
}

/** 容器名（shutdown 时按名停容器，避免 docker run 客户端被杀后容器残留）。 */
let dockerName = ''

/**
 * 统一接管子进程的 stdout/stderr/exit。
 * docker 与本地 python3 的 stdio 行为一致，所以合并到一处。
 */
function wireChild(proc: ChildProcessWithoutNullStreams): void {
  ready = false
  failed = null
  buffer = ''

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
      if (line.trim()) console.warn('[tts]', line.trim())
    }
  })

  proc.on('error', (err) => {
    child = null
    ready = false
    failed = err.message
    events.onPhase?.('failed', err.message)
    startWaiter?.reject(new Error(`tts-local 进程错误：${err.message}`))
    startWaiter = null
  })

  proc.on('exit', (code, signal) => {
    child = null
    ready = false
    startWaiter?.reject(new Error(`tts-local 退出（code=${code} signal=${signal}）`))
    startWaiter = null
  })
}

let child: ChildProcessWithoutNullStreams | null = null
let buffer = ''
let events: TtsEvents = {}
let ready = false
let failed: string | null = null
let startWaiter: { resolve: () => void; reject: (e: Error) => void } | null = null

/** 当前"代"。每次 speak +1；interrupt 设为 -1 表示全部作废。 */
let currentSeq = 0
/** 本代已收到的音频块数与起点，用来打"首块延迟"和"合成总量" */
let turnChunks = 0
let turnStartedAt = 0
/** 当前代的 turnId 与累计字节数（算播放时长，做看门狗） */
let activeTurnId: string | null = null
let activeBytes = 0
let activeSampleRate = 32000
/** 已合成完毕的 seq，以及它的看门狗定时器 */
const synthesizedSeq = new Set<number>()
let watchdog: NodeJS.Timeout | null = null

/**
 * 预合成（presynth）状态。
 *
 * ── 为什么需要它 ────────────────────────────────────────────
 *   LLM 流式出题时，第一句一到就可以开合成，但状态机此刻还没走到
 *   speak（题目文本还没提交、麦克风状态还没切）。这段音频要"先囤着"：
 *   存在这里，等 speak() 真正开始时一次性倒给渲染层。
 *   没有这层缓冲，早到的音频会因为 activeTurnId 为空被丢弃，
 *   预合成就白做了。
 */
let presynthTurn: { turnId: string; seq: number } | null = null
/**
 * 预合成是否已经收尾（done 到过）。
 *
 * 接管时要靠它决定「要不要立刻挂看门狗」：done 还没到，说明音频还在
 * 源源不断地来，此时挂上 4 秒的看门狗会在首包到达前就先超时，
 * 把这一代直接作废（症状：题目一个字都不响，麦克风却已解锁）。
 */
let presynthDone = false
/** 只预热一次：ready 可能因为引擎重启再来一遍 */
let autoPrimed = false
const presynthBuf = new Map<string, TtsAudioChunk[]>()
const presynthBytes = new Map<string, number>()

/**
 * 「整句合成完再播」开关（MIRRORA_TTS_WHOLE=0 可关掉，退回边合成边播）。
 *
 * ── 为什么需要它 ─────────────────────────────────────────
 *   GPT-SoVITS 在本机 CPU 上的吞吐就是物理下限：RTF 1.0~1.5。
 *   分块流式播放时，单块只有 0.6~1.2 秒音频，而块间空档 1.8~2.4 秒
 *   （每段都要重算参考音频特征），播放端 1.1 秒预缓冲顶不住 ——
 *   听感是「说两个字，停一下，再说两个字」。
 *
 *   把音频块先扣在主进程，等 done（这一题全部合成完）再一次性倒给
 *   渲染层，播放端队列永远是满的，中途不会有断点。
 *   代价从「中途卡」换成「开口前多等」：整题 5~6 秒音频约合成 6~10 秒。
 *
 *   想两头都要，只能换引擎（VITS/云端流式），这不是播放层能解决的。
 */
const WHOLE_UTTERANCE = process.env['MIRRORA_TTS_WHOLE'] !== '0'
/** 整句模式下暂扣的音频块；flushHeld() 一次性交给渲染层 */
let heldChunks: TtsAudioChunk[] = []

function flushHeld(): void {
  if (heldChunks.length === 0) return
  const list = heldChunks
  heldChunks = []
  let bytes = 0
  for (const c of list) bytes += Math.floor((c.pcmBase64.length * 3) / 4)
  console.log('[tts] 整句交付 ' + list.length + ' 块 / ' + Math.round(bytes / 1024) + 'KB')
  for (const chunk of list) events.onAudio?.(chunk)
}

let playbackDoneHandler: ((turnId: string) => void) | null = null

/** 由 runner 注册：渲染层播完了 → 该推进状态机了 */
export function setPlaybackDoneHandler(fn: (turnId: string) => void): void {
  playbackDoneHandler = fn
}

export function isReady(): boolean {
  return ready
}

/** 子进程会报上来的引擎名，与 resources/tts-local/main.py 的 boot 保持一致 */
export type TtsEngine = 'sovits' | 'cosyvoice2' | 'say'

export function engineName(): TtsEngine | null {
  return engineInfo?.engine ?? null
}

let engineInfo: { engine: TtsEngine; sampleRate: number } | null = null

export function lastError(): string | null {
  return failed
}

/**
 * 启动子进程。
 *
 * 与 asr.ts 的差别：init 只加载引擎（不下载模型），通常 1-3 秒；
 * GPT-SoVITS 首次要读 2 个权重文件，给到 120 秒。
 */
export async function start(evts: TtsEvents = {}): Promise<void> {
  /*
   * 合并回调，**不要整体覆盖**。
   *
   * 教训（这是「合成在跑、界面一句都收不到」的真正根因）：
   *   启动预热只关心 onPhase / onError；
   *   真正把音频广播给界面的 onAudio / onSynthDone 是在
   *   voice:ttsWarmup（渲染层请求）里注册的。
   *   旧写法是 events = evts 再 if (child) return：
   *   第二次调用在 child 已存在时直接返回，回调根本没进 events ——
   *   于是 onAudio 永远是 undefined，音频一块都没离开主进程，
   *   界面只能等看门狗超时，症状就是「面试官不出声」。
   */
  events = { ...events, ...evts }
  if (child) return

  let proc: ChildProcessWithoutNullStreams

  if (dockerEnabled()) {
    // Docker 模式（可选）：MIRRORA_TTS_DOCKER=1 时用容器承载 GPT-SoVITS。
    // 默认走本地 python3，Docker 代码保留备查。
    const ttsDir = ttsLocalDir()
    if (!ttsDir) {
      failed = 'Docker 模式：找不到 resources/tts-local 目录'
      throw new Error(failed)
    }
    const gsvDir = dockerGsvDir()
    if (!existsSync(gsvDir)) {
      failed = 'Docker 模式：GPT-SoVITS 源码目录不存在 ' + gsvDir
      throw new Error(failed)
    }
    dockerName = 'mirrora-tts-' + String(process.pid)
    proc = spawn(
      'docker',
      [
        'run',
        '--rm',
        '-i',
        '--name',
        dockerName,
        '-v',
        gsvDir + ':/workspace/GPT-SoVITS',
        '-v',
        ttsDir + ':/workspace/tts-local',
        dockerImage(),
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] }
    )
  } else {
    const script = ttsScriptPath()
    if (!script) {
      failed = '找不到 resources/tts-local/main.py'
      throw new Error(failed)
    }
    /*
     * python 解释器跟着引擎走：CosyVoice2 的依赖（torch 2.3 / conformer /
     * diffusers …）装在独立 venv 里，和 GPT-SoVITS 的 venv 互不污染 ——
     * 这也是"随时退回 GPT-SoVITS"的一部分：两个环境各自完整。
     * MIRRORA_TTS_PYTHON 仍然最高优先级，便于临时排查。
     */
    const enginePref = (process.env['MIRRORA_TTS_ENGINE'] || '').toLowerCase()
    const cosyPython =
      process.env['MIRRORA_COSYVOICE_PYTHON'] ||
      '/Users/dongbucheng/workspace/open-source/cosyvoice-venv/bin/python'
    const python =
      process.env['MIRRORA_TTS_PYTHON'] ||
      (enginePref.startsWith('cosy')
        ? cosyPython
        : '/Users/dongbucheng/workspace/open-source/GPT-SoVITS/.venv-local/bin/python')
    proc = spawn(python, [script], { stdio: ['pipe', 'pipe', 'pipe'] })
  }

  child = proc
  wireChild(proc)

  events.onPhase?.('loading', '加载语音引擎')
  write({
    type: 'init',
    engine: process.env['MIRRORA_TTS_ENGINE'] || 'auto',
    voice: process.env['MIRRORA_TTS_VOICE'] || 'hutao'
  })

  await new Promise<void>((resolve, reject) => {
    startWaiter = { resolve, reject }
    setTimeout(() => {
      if (startWaiter) {
        startWaiter = null
        reject(new Error('tts-local 初始化超时（120s）'))
      }
    }, 120_000)
  })
}

function handleLine(line: string): void {
  let msg: Record<string, unknown>
  try {
    msg = JSON.parse(line) as Record<string, unknown>
  } catch {
    console.warn('[tts] 非 JSON 输出', line.slice(0, 120))
    return
  }

  switch (msg.type) {
    case 'status':
      events.onPhase?.('loading', msg.message ? String(msg.message) : undefined)
      return

    case 'ready': {
      ready = true
      failed = null
      engineInfo = {
        engine:
          msg.engine === 'sovits' || msg.engine === 'cosyvoice2' ? (msg.engine as TtsEngine) : 'say',
        sampleRate: Number(msg.sampleRate ?? 32000)
      }
      console.log(
        `[tts] 就绪 engine=${engineInfo.engine} sr=${engineInfo.sampleRate} voice=${String(msg.voice ?? '')}`
      )
      events.onPhase?.('ready', engineInfo.engine)
      /*
       * 就绪即预热。
       *
       * 为什么要挂在这里而不是启动流程里：index.ts 的 start() 在子进程
       * spawn 完就 resolve 了，那时 ready 还是 false，prime() 会被守卫
       * 直接挡掉（日志里只有"预热完成 engine=?"）。结果第一题要多付
       * 3~4 秒的参考音频特征初始化 —— 正好是用户听感最差的时刻。
       */
      if (!autoPrimed) {
        autoPrimed = true
        setTimeout(() => {
          if (!activeTurnId && !presynthTurn) prime()
        }, 30)
      }
      startWaiter?.resolve()
      startWaiter = null
      return
    }

    case 'audio': {
      const seq = Number(msg.seq ?? 0)
      // 预合成阶段：还没有 activeTurnId，但这一代属于某道正在出题的题
      if (presynthTurn && seq === presynthTurn.seq && !activeTurnId) {
        const pcm = String(msg.pcm ?? '')
        const list = presynthBuf.get(presynthTurn.turnId) ?? []
        list.push({
          seq,
          turnId: presynthTurn.turnId,
          pcmBase64: pcm,
          sampleRate: Number(msg.sampleRate ?? 32000)
        })
        presynthBuf.set(presynthTurn.turnId, list)
        presynthBytes.set(
          presynthTurn.turnId,
          (presynthBytes.get(presynthTurn.turnId) ?? 0) + Math.floor((pcm.length * 3) / 4)
        )
        return
      }
      // 旧代的音频块直接丢（抢话后的尾巴）
      if (seq !== currentSeq || !activeTurnId) return
      const pcm = String(msg.pcm ?? '')
      activeBytes += Math.floor((pcm.length * 3) / 4)
      turnChunks += 1
      if (turnChunks === 1) {
        // 首块延迟是"面试官什么时候开口"的唯一硬指标：
        // 冷启动 12-25s、稳态 2-5s，差一个数量级，出问题先看这一行。
        console.log(
          '[tts] 首块音频 ' + (Date.now() - turnStartedAt) + 'ms 后到达（' + pcm.length + ' chars）'
        )
      }
      activeSampleRate = Number(msg.sampleRate ?? activeSampleRate)
      const chunk: TtsAudioChunk = {
        seq,
        turnId: activeTurnId,
        pcmBase64: pcm,
        sampleRate: activeSampleRate
      }
      // 整句模式：先扣着，等 done 一次性交付（见 WHOLE_UTTERANCE 注释）
      if (WHOLE_UTTERANCE) {
        heldChunks.push(chunk)
        return
      }
      events.onAudio?.(chunk)
      return
    }

    case 'done': {
      const seq = Number(msg.seq ?? 0)
      // 预合成收尾：音频已全部进缓冲，等 speak() 取走
      if (presynthTurn && seq === presynthTurn.seq && !activeTurnId) {
        presynthDone = true
        console.log('[tts] 预合成结束 seq=' + seq + ' 缓冲 ' + (presynthBuf.get(presynthTurn.turnId)?.length ?? 0) + ' 块')
        return
      }
      if (seq !== currentSeq || !activeTurnId) return
      synthesizedSeq.add(seq)
      console.log(
        '[tts] 合成结束 seq=' + seq + ' 共 ' + turnChunks + ' 块 / ' + Math.round(activeBytes / 1024) + 'KB'
      )
      const turnId = activeTurnId
      // 整句模式：全部音频在这里一次性交付，播放端一口气放完
      if (WHOLE_UTTERANCE) flushHeld()
      events.onSynthDone?.({ turnId, seq })
      armWatchdog(seq, turnId)
      return
    }

    case 'interrupted': {
      console.log('[tts] 已打断 seq=' + String(msg.seq))
      return
    }

    case 'error': {
      const message = String(msg.message ?? '未知错误')
      console.warn('[tts] ERROR:', message)
      if (msg.fatal) {
        failed = message
        ready = false
        events.onPhase?.('failed', message)
        startWaiter?.reject(new Error(message))
        startWaiter = null
      } else {
        events.onError?.(message)
        // 合成失败也要让会话继续走：直接当作"播完了"
        if (activeTurnId) finishGeneration(activeTurnId)
      }
      return
    }

    default:
      return
  }
}

/**
 * 看门狗：合成完了但渲染层迟迟不 ack（AudioContext 被挂起、
 * 渲染进程忙、音频设备切换失败……）时，也要推进状态机。
 *
 * 不设这个的话，症状是"面试官说完话了，但麦克风永远不解锁"，
 * 用户只能重进会话 —— 比没声音更难查。
 */
function armWatchdog(seq: number, turnId: string): void {
  if (watchdog) {
    clearTimeout(watchdog)
    watchdog = null
  }
  const seconds = activeSampleRate > 0 ? activeBytes / (activeSampleRate * 2) : 3
  const ms = Math.min(Math.max(seconds * 1000 + 3000, 4000), 120_000)
  watchdog = setTimeout(() => {
    watchdog = null
    if (seq !== currentSeq) return
    console.warn(`[tts] 看门狗触发（${Math.round(ms)}ms 未收到播放完成），强制推进`)
    finishGeneration(turnId)
  }, ms)
}

/** 一次播报正常收尾：清状态 + 通知 runner */
function finishGeneration(turnId: string): void {
  if (watchdog) {
    clearTimeout(watchdog)
    watchdog = null
  }
  currentSeq = -1 // 作废本代后续迟到的块
  activeTurnId = null
  activeBytes = 0
  heldChunks = []
  playbackDoneHandler?.(turnId)
}

/**
 * 渲染层 ack：这句话真的播完了。
 *
 * turnId 要核对 —— 抢话后可能收到上一句的迟到 ack，
 * 用它去推进状态机会让"下一题"提前解锁。
 */
export function notifyPlaybackDone(turnId: string): void {
  if (!activeTurnId || activeTurnId !== turnId) return
  finishGeneration(turnId)
}

/**
 * 合成并推流。
 *
 * 返回值：
 *   spoken=false 表示这次没能出声（引擎不可用 / 子进程挂了），
 *   调用方要退回"等一小会儿就当说完"的老路径，
 *   否则整场面试卡在 asking（麦克风永远不解锁）。
 */
export async function speak(input: {
  turnId: string
  text: string
  speed?: number
}): Promise<{ spoken: boolean; seq: number; estimatedMs: number }> {
  const text = (input.text ?? '').trim()
  if (!text) return { spoken: false, seq: -1, estimatedMs: 0 }

  if (!ready) {
    try {
      await start(events)
    } catch (err) {
      console.warn('[tts] 不可用，退回静默播报：', (err as Error).message)
      return { spoken: false, seq: -1, estimatedMs: 0 }
    }
  }

  /*
   * 有预合成就直接接管那一代，不再重发文本。
   *
   * 复用同一个 seq 而不是新开一代，是因为 Python 那边可能还在往
   * 这一代追加音频（LLM 还在吐后面的句子）；换 seq 会让这些块全部被
   * "旧代"规则丢掉，后半句就哑了。
   */
  const pre = presynthTurn
  const adopt = pre && pre.turnId === input.turnId ? pre : null
  if (adopt) {
    currentSeq = adopt.seq
  } else {
    currentSeq += 1
  }
  const seq = currentSeq
  activeTurnId = input.turnId
  activeBytes = 0
  turnChunks = 0
  turnStartedAt = Date.now()

  if (adopt && pre) {
    presynthTurn = null
    const buffered = presynthBuf.get(input.turnId) ?? []
    presynthBuf.delete(input.turnId)
    const bytes = presynthBytes.get(input.turnId) ?? 0
    presynthBytes.delete(input.turnId)
    activeBytes = bytes
    turnChunks = buffered.length
    if (buffered.length > 0) activeSampleRate = buffered[buffered.length - 1].sampleRate
    console.log(
      '[tts] 接管预合成 seq=' + seq + ' 已有 ' + buffered.length + ' 块 / ' + Math.round(bytes / 1024) + 'KB'
    )
    if (WHOLE_UTTERANCE) {
      // 整句模式：并进待交付队列，done 到达（或已经到达）时一起交出
      heldChunks.push(...buffered)
    } else {
      // 音频已经在手上：立刻倒给渲染层，避免"等下一块才出声"
      for (const chunk of buffered) events.onAudio?.(chunk)
    }
    /*
     * 只有当整段已经合成完（done 到过）时才交付并挂看门狗。
     * 还在流式合成时不挂：首包要 2~4 秒，看门狗下限 4 秒，
     * 挂上去等于自断（曾在实测中把整道题静音掉）。
     * 后续 done 到达时会走正常分支挂上。
     */
    if (presynthDone) {
      flushHeld()
      armWatchdog(seq, input.turnId)
    }
    return { spoken: true, seq, estimatedMs: Math.max(1500, text.length * 200) }
  }
  if (watchdog) {
    clearTimeout(watchdog)
    watchdog = null
  }

  heldChunks = []
  console.log('[tts] speak seq=' + seq + ' turnId=' + input.turnId + ' len=' + text.length)
  write({ type: 'synthesize', seq, text, speed: input.speed ?? 1.0 })
  // 粗略估长：中文约 5 字/秒
  return { spoken: true, seq, estimatedMs: Math.max(1500, text.length * 200) }
}

/**
 * 预合成：题目文本在 LLM 流式生成时就在引擎侧排队。
 *
 * 与 speak() 的区别只有两点：不设 activeTurnId（音频进缓冲），
 * 以及 final=false（不收尾 —— 后面的句子还会追加上来）。
 * 任何一步不满足（引擎没起、上一题还在播）就直接放弃，
 * 让 speak() 走原来的整句路径。
 */
export function presynth(turnId: string, text: string): void {
  const t = (text ?? '').trim()
  if (!t || !ready || activeTurnId) return
  // 新一代预合成开始：把上一道没被接管的缓冲扔掉
  if (presynthTurn && presynthTurn.turnId !== turnId) {
    presynthBuf.delete(presynthTurn.turnId)
    presynthBytes.delete(presynthTurn.turnId)
  }
  if (!presynthTurn || presynthTurn.turnId !== turnId) {
    currentSeq += 1
    presynthTurn = { turnId, seq: currentSeq }
    presynthDone = false
    presynthBuf.set(turnId, [])
    presynthBytes.set(turnId, 0)
    console.log('[tts] 预合成开始 turnId=' + turnId + ' seq=' + currentSeq + ' len=' + t.length)
  }
  write({ type: 'synthesize', seq: presynthTurn.seq, text: t, speed: 1.0, final: false })
}

/** 追加一句（LLM 还在吐后面的话）—— 与预合成共用同一代 */
export function appendSynth(turnId: string, text: string): void {
  const t = (text ?? '').trim()
  if (!t || !presynthTurn || presynthTurn.turnId !== turnId) return
  /*
   * head:false —— 首段已经单独送过了，这一段不用再切。
   * 每次切分都是一次完整的推理调用（参考音频特征重算 + 首包），
   * 切得越碎总时长越长：实测同一句切成 3 段要 17s，切成 2 段 10s 以内。
   */
  write({ type: 'synthesize', seq: presynthTurn.seq, text: t, speed: 1.0, final: false, head: false })
}

/** 文本已经全部投递：让引擎在排空队列后发 done */
export function endSynth(turnId: string): void {
  if (!presynthTurn || presynthTurn.turnId !== turnId) return
  write({ type: 'synth_end', seq: presynthTurn.seq })
}

/** 丢弃某题的预合成（出题失败 / 用户抢话） */
export function dropPresynth(turnId?: string): void {
  if (!presynthTurn) return
  if (turnId && presynthTurn.turnId !== turnId) return
  presynthBuf.delete(presynthTurn.turnId)
  presynthBytes.delete(presynthTurn.turnId)
  presynthTurn = null
  presynthDone = false
}

/**
 * 预热：让 Python 侧提前把 g2pw / BERT 这些"首次调用才初始化"的东西跑一遍。
 *
 * ── 为什么必须发一次真实合成 ────────────────────────────
 *   实测（M1 Pro，CPU）：冷启动第一句首包 24.5s、整句 32.7s；
 *   第二句（稳态）首包 4.3s、整句 7.4s。差出来的 20 秒全在
 *   多音字模型和特征提取的首次初始化上。app 启动时付掉，
 *   用户就不会在第一题上盯着"面试官正在思考"。
 *
 * ── 为什么不会出声、不会污染播放 ──────────────────────
 *   seq 不递增（用当前代），且故意不设 activeTurnId——
 *   handleLine 里 audio / done 两个分支都有 `!activeTurnId` 守卫，
 *   整段音频直接丢弃。下一次 speak() 会 currentSeq+1，正常播报。
 */
export function prime(text = '你好。'): void {
  // 已经在播一题时不要再发：prime 用的是当前 seq，
  // 会被当成那一代的音频推到渲染层。
  if (!ready || activeTurnId || presynthTurn) return
  console.log('[tts] 预热合成（音频丢弃，只为把首帧初始化付掉）')
  write({ type: 'synthesize', seq: currentSeq, text, speed: 1.0 })
}

/** 抢话：作废当前代，Python 侧也会在下一个音频块处停下 */
export function interrupt(): void {
  if (watchdog) {
    clearTimeout(watchdog)
    watchdog = null
  }
  currentSeq = -1
  activeTurnId = null
  activeBytes = 0
  heldChunks = []
  synthesizedSeq.clear()
  write({ type: 'interrupt' })
}

export function shutdown(): void {
  interrupt()
  try {
    write({ type: 'stop' })
  } catch {
    /* 进程可能已经没了 */
  }
  child?.kill()
  child = null
  ready = false
}

function write(obj: Record<string, unknown>): void {
  if (!child?.stdin.writable) return
  child.stdin.write(JSON.stringify(obj) + '\n')
}
