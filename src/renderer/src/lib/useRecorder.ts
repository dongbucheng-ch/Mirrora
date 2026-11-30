/**
 * 麦克风采集 —— 把用户的语音变成 Int16LE PCM。
 *
 * ── 为什么在 renderer 而不是 main ──────────────────────────
 *   Web Audio API 只能在渲染进程用（docs/09 §3）。
 *   main 只负责把 PCM 转发给 asr-local 子进程。
 *
 * ── 为什么用 ScriptProcessorNode 而不是 AudioWorklet ────────
 *   踩过的坑：AudioWorklet.addModule() 必须从 URL 加载脚本，
 *   而渲染层的 CSP 是 `script-src 'self'`，拒绝 blob: 与 data:。
 *   实测 addModule 静默失败 —— getUserMedia 成功但后面全卡住。
 *
 *   三条出路：
 *     a. 放宽 CSP 加 blob:      → 削弱整个渲染层的脚本来源限制，不可接受
 *     b. 走 file://            → asar 内路径在打包后不可靠
 *     c. ScriptProcessorNode    → 主线程执行，不加载外部脚本，CSP 不管
 *
 *   ScriptProcessorNode 虽被标记废弃，但 Chromium 完整支持且没有移除计划。
 *   对这个场景（16k 单声道语音）性能完全够 —— 每 4096 帧回调一次，
 *   48kHz 下约 85ms 一次，开销可以忽略。
 *
 * ── 采样率为什么要重采样 ──────────────────────────────────
 *   麦克风通常是 48kHz，asr-local 期望 16kHz（Apple Speech 的 best format）。
 *   传 48k 会让数据量×3，且 base64 后有 2MB 行长度限制（main.swift:251）。
 */

/** 目标采样率。与 asr-local 的 format 一致（int16@16000） */
const TARGET_RATE = 16000

export interface RecorderHandle {
  /**
   * 已通过 onChunk 流式送出的字节数（Int16 2 字节/样本）。
   *
   * 与 main 侧 asr.ts 的 roundBytes 对比，可定位"吞字"发生在采集/IPC/ASR 哪一段。
   */
  readonly sentBytes: number
  /**
   * 停止采集。
   *
   * 返回 avgAmp 用于判断"是否真的录到人声"：
   *   正常说话 avgAmp 在 300-3000（Int16 范围内）
   *   纯环境底噪 30-100
   *   设备没选对 / 被静音 < 20
   *
   * 这个数字是排查"识别为空"的第一手证据，比猜设备好。
   */
  stop: () => Promise<{
    pcm: ArrayBuffer
    sampleRate: number
    avgAmp: number
    peak: number
    /** 实际通过 onChunk 送出的字节数（含首尾补的静音），与 main 侧 roundBytes 对比定位吞字 */
    sentBytes: number
  }>
  /** 当前电平 0-1，驱动波形 */
  level: () => number
}

export interface RecorderOptions {
  /**
   * 输入设备 id。'default' 或空表示跟随系统默认。
   *
   * 为什么要显式指定：系统里常有多个输入（内置麦克风 / iPhone 连续互通 /
   * 外接声卡）。不指定时取系统默认，而默认可能是用户身边没有的设备 ——
   * 那样录到的就是纯静音，表现为"说了话但识别不出字"。
   */
  deviceId?: string

  /**
   * 流式回调：每 ~100ms 吐一块已转好的 Int16LE 16k PCM。
   *
   * 为什么需要它（性能关键）：
   *   最初是"松手后一次性送整段"，结果 4 秒音频要等 4 秒才出字 ——
   *   ASR 在说话期间完全空闲，等于把流式能力浪费了。
   *   改成边说边送之后，松手时只剩最后 ~200ms 要处理。
   */
  onChunk?: (pcm: ArrayBuffer) => void
}

/** 把任意采样率的 Float32 降采样到 16k 并转 Int16LE */
function toInt16At16k(chunks: Float32Array[], sourceRate: number): ArrayBuffer {
  let total = 0
  for (const c of chunks) total += c.length
  if (total === 0) return new ArrayBuffer(0)

  const merged = new Float32Array(total)
  let off = 0
  for (const c of chunks) {
    merged.set(c, off)
    off += c.length
  }

  // 简单抽取降采样。对语音识别足够 ——
  // 严格抗混叠要 FFT，代价远大于收益（16k 对 ASR 已经够用）。
  const ratio = sourceRate / TARGET_RATE
  const outLen = Math.floor(merged.length / ratio)
  const out = new Int16Array(outLen)
  for (let i = 0; i < outLen; i++) {
    const v = merged[Math.floor(i * ratio)]
    // 裁剪到 [-1,1] 再映射到 int16，防止削波溢出
    out[i] = Math.max(-1, Math.min(1, v)) * 0x7fff
  }
  return out.buffer
}

/**
 * 开始录音。
 *
 * 返回句柄而不是直接给 Promise：调用方需要在录音过程中读 level 驱动波形，
 * 松手时才 stop 拿数据。
 */
export async function startRecording(opts: RecorderOptions = {}): Promise<RecorderHandle> {
  /*
   * 音频约束。
   *
   * ── 为什么关掉 echoCancellation 和 noiseSuppression ──────────
   *   实测（同一台 MacBook，同一次说话）：
   *     echoCancellation+noiseSuppression 开：avg=27  peak=152
   *     全关                              ：avg=99  peak=4339
   *   差了 3.7 倍。Chrome 的 AEC 会在检测到"没有远端播放"时
   *   仍然作用于麦克风信号，把人声当回声压掉。
   *
   *   面试场景本来就是半双工（TTL 播完才开麦），不需要 AEC。
   *
   * ── 为什么保留 autoGainControl ──────────────────────────────
   *   它是提高音量而不是降低，对安静环境有帮助。
   *
   * ── 为什么指定 deviceId（②） ────────────────────────────────
   *   系统里可能有多个输入（内置麦克风 / iPhone 连续互通 / 外接声卡）。
   *   不指定时取系统默认，而默认可能是一个不在身边的设备 ——
   *   那样录到的就是纯静音。所以从设置里读用户选的设备。
   */
  const audioConstraints: MediaTrackConstraints = {
    channelCount: 1,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: true
  }

  // 'default' 或空 → 用系统默认设备；具体 id → 精确指定
  const deviceId = opts.deviceId
  if (deviceId && deviceId !== 'default') {
    audioConstraints.deviceId = { exact: deviceId }
  }

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints })
  } catch (err) {
    // 指定的设备不存在（比如拔掉了外接声卡）→ 回退到系统默认，
    // 而不是让用户卡在"录音启动失败"。设备变化是常态。
    const e = err as Error
    if (e.name === 'OverconstrainedError' || e.name === 'NotFoundError') {
      console.warn('[rec] 指定设备不可用，回退到系统默认:', deviceId)
      delete audioConstraints.deviceId
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints })
    } else {
      throw err
    }
  }

  const ctx = new AudioContext()
  // 某些情况下 AudioContext 起来是 suspended，必须显式 resume
  if (ctx.state === 'suspended') await ctx.resume()

  const sourceRate = ctx.sampleRate
  const source = ctx.createMediaStreamSource(stream)

  const chunks: Float32Array[] = []

  /**
   * 流式送出用的待送缓冲。
   *
   * 为什么单独一个 buffer 而不是每次重转 chunks：
   *   重转整段会让单次回调的开销随录音时长线性增长 ——
   *   说 60 秒时每次要处理 60 秒音频，主线程直接卡死。
   *   这里只累积「还没送出的那部分」，送完即清空。
   */
  let sendBuf: number[] = []
  /** 已通过 onChunk 送出的字节总数（含残留与静音）——排查吞字用 */
  let sentBytes = 0
  const send = (buf: ArrayBuffer): void => {
    sentBytes += buf.byteLength
    opts.onChunk!(buf)
  }
  /**
   * 降采样游标：下一次该从本块的第几个样本开始取。
   * 必须是「跨回调累加」的偏移，不能每块归零（见下方 onaudioprocess 的说明）。
   */
  let resamplePos = 0

  // ScriptProcessorNode：主线程回调，不加载外部脚本，CSP 无影响。
  // 4096 帧在 48kHz 下约 85ms，语音场景足够。
  const proc = ctx.createScriptProcessor(4096, 1, 1)
  proc.onaudioprocess = (e) => {
    // 必须拷贝 —— inputBuffer 会被复用
    const fresh = new Float32Array(e.inputBuffer.getChannelData(0))
    chunks.push(fresh)
    totalSamples += fresh.length
    // 顺手统计音量（在源采样率上算，不必等降采样）
    for (let k = 0; k < fresh.length; k++) {
      const v = Math.abs(fresh[k])
      absSum += v
      if (v > peakAbs) peakAbs = v
    }

    if (!opts.onChunk) return

    /*
     * 增量降采样：源采样率 → 16k。
     *
     * 关键：decimatePos 必须是「在整个音频里的绝对位置」，
     * 而不是「在本次回调里的相对位置」。
     *
     * 踩过的坑：最初写成
     *     let pos = 0
     *     while (pos < fresh.length) { ... pos += ratio }
     *     resamplePhase = pos - fresh.length
     *   resamplePhase 每块都是负数（48k/16k=3，一块 4096 帧只产出 ~1365 个样本，
     *   pos 停在 4095，减去 4096 得 -1）。下一块从 -1 开始又立刻超界，
     *   循环体一次都不进 —— 于是 sendBuf 永远攒不够 100ms，
     *   onChunk 从不触发，ASR 一个字都收不到。
     *
     * 现在用累加的绝对位置：每块结束时把 pos 减去本块长度，
     * 剩下的就是「下一条该取的样本相对下一块开头的偏移」。
     */
    const ratio = sourceRate / TARGET_RATE
    let pos = resamplePos
    while (pos < fresh.length) {
      sendBuf.push(Math.max(-1, Math.min(1, fresh[Math.floor(pos)])) * 0x7fff)
      pos += ratio
    }
    // pos 现在 >= fresh.length，减去本块长度得到下一块的起点偏移
    resamplePos = pos - fresh.length

    // 攒够约 100ms（16k 下 1600 样本）再送出，减少 IPC 次数
    if (sendBuf.length >= TARGET_RATE / 10) {
      const i16 = new Int16Array(sendBuf)
      sendBuf = []
      send(i16.buffer)
    }
  }

  /*
   * 开头补 200ms 静音。
   *
   * 为什么：SpeechAnalyzer 新 session（或 flush 后重开的 session）刚建立时，
   * 如果第一个缓冲就是人声起音，模型还没"热"，起音的辅音容易被吃掉
   * （"张三"识别成"三"）。先送一段静音让模型进入稳态。
   *
   * 这段静音也会进入 chunks（最终 pcm），对时长统计无影响（0.2s）。
   */
  if (opts.onChunk) {
    const lead = new Int16Array(Math.round((TARGET_RATE * 200) / 1000))
    send(lead.buffer)
  }

  source.connect(proc)
  // 必须连到 destination 才会触发 onaudioprocess（规范要求）
  proc.connect(ctx.destination)

  // 电平检测
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 256
  source.connect(analyser)
  const arr = new Uint8Array(analyser.frequencyBinCount)

  let stopped = false
  let totalSamples = 0
  /** 累计绝对值和，用于算平均音量 */
  let absSum = 0
  /** 峰值 */
  let peakAbs = 0

  return {
    get sentBytes() {
      return sentBytes
    },
    async stop() {
      if (stopped) {
        return { pcm: new ArrayBuffer(0), sampleRate: TARGET_RATE, avgAmp: 0, peak: 0, sentBytes }
      }
      stopped = true

      /*
       * 先别停采集 —— 浏览器音频管线里还有 ~85ms 没送出来。
       *
       * ── 这是"吞字"的最后一层原因（踩过的坑）─────────────────
       *   ScriptProcessorNode 的缓冲区是 4096 帧（48k 下约 85ms）。
       *   用户松手的瞬间，最后一批音频还在管线里没触发 onaudioprocess。
       *   如果立刻把回调置 null，那 85ms 就永远丢了 ——
       *   表现是最后一个字（或半个字）被吃掉。
       *
       *   实测对比：
       *     · say 生成的完整音频（无丢帧）→ ASR 输出 "两年全展"  ✅
       *     · 真实录音（丢最后 85ms）    → ASR 输出 "两年全"     ❌
       *   两者只差最后一个字，正好是一个缓冲区的量。
       *
       *   修法：先等 120ms 让管线排空，再摘回调。
       *   120ms > 85ms（一个缓冲），留 35ms 余量。
       */
      await new Promise((r) => setTimeout(r, 120))
      proc.onaudioprocess = null

      /*
       * 把残留缓冲送完 —— 这是丢失最后半句话的直接原因。
       *
       * 攒批逻辑是「满 1600 样本（100ms）才送」。用户松手时，
       * sendBuf 里可能还剩 1-1599 个样本没送出去，直接丢弃就丢了最多 100ms 音频。
       * 实测症状："三年前端，两年全栈" 变成 "三年前端" —— 后半句整段消失。
       *
       * 这里在关闭节点前把余量补送，保证录到的每一个样本都到达 ASR。
       */
      /*
       * 收尾：残留缓冲 → 补静音 → 不等（静音 burst 送达很快）。
       *
       * ── 为什么要补静音（这是吞字的真正根因）─────────────────
       *   Apple Speech 靠「静音」判断一句话结束。实测（已知音频，末尾"全栈"）：
       *     无静音    → 31字，末尾"两年"       ❌ 最后两个词被吞
       *     100-250ms → 31字，末尾"两年"       ❌ 不够
       *     300ms     → 33字，末尾"两年全展"   ✅ 临界点
       *     600ms     → 33字                   ✅
       *
       *   分析真实录音的音量包络：说话结束时只有约 200ms 的自然停顿，
       *   不足 ASR 需要的 300ms，所以最后一个词永远定不了稿。
       *
       * ── 为什么是 300ms 不是 600ms ───────────────────────────
       *   300ms 是实测的临界值。600ms 只是白等 ——
       *   burst 发送下静音几乎瞬间消化，多补的部分不增加任何准确率。
       *
       * ── 为什么不用 VAD 自适应 ──────────────────────────────
       *   试过：先算出录音已有 200ms 尾静音，只补差额 100ms（总 300ms）。
       *   结果**失败**（31 字，仍丢词）。
       *   说明 ASR 要的是「补进来的静音本身够长」，不是「总静音够长」。
       *   所以固定补 300ms，不看已有静音。
       *
       * ── 为什么不用重送尾段（post-roll replay）──────────────
       *   重送最后 300ms 真实音频也有效（实测通过），
       *   但会把同样的词送两遍，依赖 ASR 自己不去重 ——
       *   风险不如直接补静音可控。补静音是无害的。
       */
      console.log(
        '[rec] stop: 残留 sendBuf=' + sendBuf.length + ' 样本, 已流式送出 ' + sentBytes + 'B'
      )
      if (opts.onChunk) {
        // ① 先送残留缓冲（不足 100ms 的那部分）
        if (sendBuf.length > 0) {
          const tail = new Int16Array(sendBuf)
          sendBuf = []
          send(tail.buffer)
        }

        /*
         * ② 补静音，让 ASR 收敛最后一个词。
         *
         * 实测临界值是 300ms（更短会丢尾词），取 500ms 留余量：
         * 慢语速 / 松手特别快的边界 case 下 300ms 仍会吞。
         * 补静音无害——burst 发送下几乎瞬间消化，多 200ms 只多几 KB。
         */
        const SILENCE_MS = 500
        const silenceSamples = Math.round((TARGET_RATE * SILENCE_MS) / 1000)
        send(new Int16Array(silenceSamples).buffer)
      }
      console.log('[rec] stop: 累计送出 ' + sentBytes + 'B（含首尾静音）')
      try {
        source.disconnect()
      } catch {
        /* 已断开 */
      }
      try {
        proc.disconnect()
      } catch {
        /* 已断开 */
      }
      stream.getTracks().forEach((t) => t.stop())

      const pcm = toInt16At16k(chunks, sourceRate)
      chunks.length = 0

      // Float32 的 0-1 映射到 Int16 的 0-32767
      const avgAmp = totalSamples ? Math.round((absSum / totalSamples) * 0x7fff) : 0
      const peak = Math.round(peakAbs * 0x7fff)

      try {
        await ctx.close()
      } catch {
        /* 已关闭 */
      }
      return { pcm, sampleRate: TARGET_RATE, avgAmp, peak, sentBytes }
    },

    level() {
      analyser.getByteTimeDomainData(arr)
      let sum = 0
      for (let i = 0; i < arr.length; i++) {
        const v = (arr[i] - 128) / 128
        sum += v * v
      }
      return Math.min(1, Math.sqrt(sum / arr.length) * 3)
    }
  }
}
