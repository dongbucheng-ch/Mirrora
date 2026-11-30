/**
 * 面试官语音播放器（渲染层）。
 *
 * ── 为什么播放放在渲染层，不放在 main ─────────────────────
 *   Electron 主进程没有 Web Audio：想出声只能 spawn `afplay` 之类的
 *   外部进程。那样抢话要杀进程（声音切断很突兀、还残留文件），
 *   音量、闪避（候选人说话时压低面试官）都没法做。
 *   渲染层用 AudioContext 原生播放，这些能力全在。
 *
 * ── 世代（generation）是什么 ──────────────────────────────
 *   每次 `tts:started` 开启一代，收到 `tts:finished` 或 interrupt()
 *   即作废。之后到达的旧代音频块全部丢弃 —— 否则抢话后会听到
 *   上一句的尾巴（"用户已经开口了，耳机里又冒出来半句面试官的话"）。
 *   主进程侧的 seq 是同一套机制，两层一起丢才稳。
 *
 * ── 为什么播完才 ack，而不是收到就 ack ────────────────────
 *   状态机把麦克风解锁绑在"播完"上。收完音频 ≠ 听完音频：
 *   太早 ack，用户开口时耳机里还响着题目，ASR 会把题目声音也录进去，
 *   答案开头就带一串"请先做个自我介绍"。
 */

export interface VoicePlayer {
  /**
   * 在用户手势里解锁 AudioContext。
   *
   * 自动播放策略（Chromium autoplay policy）：没有用户激活时新建的
   * AudioContext 处于 'suspended'，此时 createBufferSource().start()
   * 不会推进 currentTime —— 结果是"一句都不响，而且 onended 永不触发"，
   * 队列卡在第一块，主进程只能等看门狗超时。必须靠手势 resume 一次。
   */
  unlock(): void
  /** 开始一题播报（收到 tts:started 时调用） */
  begin(turnId: string): void
  /** 收到 main 推来的音频块 */
  push(item: { seq: number; turnId: string; pcmBase64: string; sampleRate: number }): void
  /** main 告知本段合成结束（队列放空且无在播 → 触发 onFinished） */
  markSynthDone(info: { turnId: string; seq: number }): void
  /** 抢话：掐掉当前正在播的 + 清空队列 */
  interrupt(): void
  /** 播报已收尾（tts:finished），清掉当前代以免迟到块被播放 */
  clearTurn(turnId: string): void
  /** 会话结束：清空一切，不触发 onFinished */
  reset(): void
}

/**
 * 诊断：把渲染层的播放状态打到主进程终端。
 * 渲染层的 console 在 electron-vite 的终端里看不到 —— 没有这条通道，
 * "面试官不出声"就只能靠猜是没收到音频、AudioContext 被挂起、还是解码失败。
 * 只在关键节点调用（首块 / 报错 / 收尾），不刷屏。
 */
function dbg(msg: string): void {
  // 打包版没有终端，这条通道只会白耗 IPC
  if (!import.meta.env.DEV) return
  try {
    window.api?.ttsDebug?.(msg)
  } catch {
    // 诊断失败不能影响播放
  }
}

export function useVoicePlayer(opts: { onFinished?: (turnId: string) => void }): VoicePlayer {
  let ctx: AudioContext | null = null
  /** 当前世代的 turnId；null 表示没有在播/在等的播报 */
  let activeTurnId: string | null = null
  let queue: { seq: number; turnId: string; pcmBase64: string; sampleRate: number }[] = []
  let playing = false
  let synthDone = false
  let finishedFired = false

  /*
   * 预缓冲（"2+3" 里的 3）。
   *
   * 问题：合成块是"一句一块"陆续到的，块间隔 1~3 秒。收到第一块就开播，
   *   一旦这块放完下一块还没到，耳机里就出现一个明显的空档 ——
   *   听感上就是"吐字卡顿"。
   * 做法：等到手上攒够 PREBUFFER_SEC 秒音频再起播，用缓冲区吃掉
   *   后面的到达抖动。攒不够也不能干等（短句就只有 0.8 秒音频），
   *   所以再设一个 PREBUFFER_WAIT_MS 上限，到点无论如何先开口。
   */
  const PREBUFFER_SEC = 1.1
  const PREBUFFER_WAIT_MS = 900
  /** 队列里尚未播放的音频总时长（秒） */
  let bufferedSec = 0
  let preTimer: ReturnType<typeof setTimeout> | null = null

  function clearPreTimer(): void {
    if (preTimer) {
      clearTimeout(preTimer)
      preTimer = null
    }
  }

  function ensureCtx(): AudioContext | null {
    try {
      if (!ctx) {
        const AC =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (!AC) return null
        ctx = new AC()
      }
      // 自动播放策略：Electron 下通常允许，被拦时尝试恢复一次。
      // 注意：resume() 是异步的，state 可能还是 'suspended' ——
      // 这正是不出声的头号嫌疑，必须打出来。
      if (ctx.state === 'suspended') {
        dbg('AudioContext suspended，尝试 resume()')
        void ctx.resume().then(
          () => dbg('AudioContext resume() 完成 state=' + ctx!.state),
          (err: Error) => dbg('AudioContext resume() 失败: ' + err.message)
        )
      }
      return ctx
    } catch (err) {
      console.warn('[tts-player] AudioContext 不可用:', (err as Error).message)
      return null
    }
  }

  function decode(item: { pcmBase64: string }): Float32Array {
    const binary = atob(item.pcmBase64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    const view = new DataView(bytes.buffer)
    const n = Math.floor(bytes.length / 2)
    const out = new Float32Array(n)
    for (let i = 0; i < n; i++) out[i] = view.getInt16(i * 2, true) / 32768
    return out
  }

  /**
   * 本块的兜底推进定时器。
   *
   * AudioContext 被挂起 / 音频设备切换时 onended 可能永不触发，
   * 没有兜底的话队列会永久卡在第一块（症状：一句都不响 + 永不 ack）。
   */
  let playTimer: ReturnType<typeof setTimeout> | null = null

  function clearPlayTimer(): void {
    if (playTimer) {
      clearTimeout(playTimer)
      playTimer = null
    }
  }

  /** 串行播放：等当前块播完再播下一块，避免队列挤压后一次性爆出声音 */
  function playNext(): void {
    clearPlayTimer()
    clearPreTimer()
    const c = ensureCtx()
    if (!c || !activeTurnId) return
    // 挂起状态下 start() 静默无效：先尝试恢复，不阻塞（resume 是异步的）
    if (c.state !== 'running') void c.resume().catch(() => {})

    if (queue.length === 0) {
      playing = false
      maybeFinish()
      return
    }

    const item = queue.shift()!
    bufferedSec -= durationSec(item)
    if (bufferedSec < 0) bufferedSec = 0
    playing = true
    try {
      const frames = decode(item)
      // 空块直接跳过（say 引擎切块时可能出现极短尾块）
      if (frames.length === 0) {
        playNext()
        return
      }
      const buffer = c.createBuffer(1, frames.length, item.sampleRate || c.sampleRate)
      // 用 getChannelData().set() 而不是 copyToChannel() ——
      // decode 返回的 Float32Array 是 ArrayBufferLike，直接传给
      // copyToChannel 在 TS 5.7 的 Float32Array<ArrayBuffer> 签名下不过。
      buffer.getChannelData(0).set(frames)
      const src = c.createBufferSource()
      src.buffer = buffer
      src.connect(c.destination)


      // onended 与兜底定时器都可能触发，用 ended 保证只推进一次
      let ended = false
      const finishOne = (): void => {
        if (ended) return
        ended = true
        clearPlayTimer()
        if (activeTurnId !== item.turnId) {
          // 中途被抢话：剩下的块不再播
          playing = false
          return
        }
        playNext()
      }
      src.onended = finishOne
      const seconds = frames.length / (item.sampleRate || c.sampleRate)
      playTimer = setTimeout(finishOne, Math.max(200, seconds * 1000 + 500))
      src.start(0)
    } catch (err) {
      dbg('播放失败: ' + (err as Error).message)
      console.warn('[tts-player] 播放失败:', (err as Error).message)
      playNext()
    }
  }

  /** 一块 PCM 的时长（秒）。不 decode 也能算：16bit 单声道。 */
  function durationSec(item: { pcmBase64: string; sampleRate: number }): number {
    const bytes = Math.floor((item.pcmBase64.length * 3) / 4)
    const samples = bytes / 2
    return samples / (item.sampleRate || 32000)
  }

  function maybeFinish(): void {
    if (finishedFired || !synthDone || !activeTurnId || queue.length > 0 || playing) return
    finishedFired = true
    dbg('播放收尾，ack turnId=' + activeTurnId)
    const turnId = activeTurnId
    activeTurnId = null
    synthDone = false
    queue = []
    opts.onFinished?.(turnId)
  }

  function push(item: {
    seq: number
    turnId: string
    pcmBase64: string
    sampleRate: number
  }): void {
    // 旧代（抢话前的尾巴）直接丢
    if (!activeTurnId || item.turnId !== activeTurnId) {
      dbg(
        '丢弃音频块：' +
          (!activeTurnId ? '没有 activeTurnId' : 'turnId 不匹配 ' + item.turnId + '≠' + activeTurnId)
      )
      return
    }
    if (queue.length === 0) {
      dbg(
        '收到音频块 seq=' +
          item.seq +
          ' bytes=' +
          item.pcmBase64.length +
          ' sr=' +
          item.sampleRate
      )
    }
    queue.push(item)
    bufferedSec += durationSec(item)

    if (playing) return
    // 合成已经收尾：没有更多块会来，攒着也没意义
    if (synthDone || bufferedSec >= PREBUFFER_SEC) {
      playNext()
      return
    }
    if (!preTimer) {
      preTimer = setTimeout(() => {
        preTimer = null
        if (!playing && activeTurnId && queue.length > 0) playNext()
      }, PREBUFFER_WAIT_MS)
    }
  }

  function unlock(): void {
    const c = ensureCtx()
    if (c && c.state !== 'running') {
      void c.resume().then(
        () => dbg('unlock 完成 state=' + c.state),
        (err: Error) => dbg('unlock 失败: ' + err.message)
      )
    }
  }

  function begin(turnId: string): void {
    dbg('begin 世代 turnId=' + turnId)
    clearPreTimer()
    bufferedSec = 0
    // 上一题没清干净的情况（比如抢话后状态机直接换题）：直接重置
    if (activeTurnId && activeTurnId !== turnId) {
      interrupt()
    }
    activeTurnId = turnId
    queue = []
    playing = false
    synthDone = false
    finishedFired = false
  }

  function markSynthDone(info: { turnId: string; seq: number }): void {
    if (!activeTurnId || info.turnId !== activeTurnId) return
    synthDone = true
    maybeFinish()
  }

  function clearTurn(turnId: string): void {
    if (activeTurnId !== turnId) return
    clearPlayTimer()
    clearPreTimer()
    bufferedSec = 0
    activeTurnId = null
    queue = []
    synthDone = false
    finishedFired = false
    playing = false
  }

  function interrupt(): void {
    clearPlayTimer()
    clearPreTimer()
    bufferedSec = 0
    activeTurnId = null
    queue = []
    synthDone = false
    finishedFired = false
    playing = false
    // 已经在播的块靠 onended 里的 activeTurnId 校验自行短路
  }

  function reset(): void {
    interrupt()
  }

  return { unlock, begin, push, markSynthDone, interrupt, clearTurn, reset }
}
