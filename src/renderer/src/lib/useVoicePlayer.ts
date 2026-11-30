export interface VoicePlayer {
  unlock(): void
  begin(turnId: string): void
  push(item: { seq: number; turnId: string; pcmBase64: string; sampleRate: number }): void
  markSynthDone(info: { turnId: string; seq: number }): void
  interrupt(): void
  clearTurn(turnId: string): void
  reset(): void
}

function dbg(msg: string): void {
  if (!import.meta.env.DEV) return
  try {
    window.api?.ttsDebug?.(msg)
  } catch {}
}

export function useVoicePlayer(opts: { onFinished?: (turnId: string) => void }): VoicePlayer {
  let ctx: AudioContext | null = null
  let activeTurnId: string | null = null
  let queue: { seq: number; turnId: string; pcmBase64: string; sampleRate: number }[] = []
  let playing = false
  let synthDone = false
  let finishedFired = false

  const PREBUFFER_SEC = 1.1
  const PREBUFFER_WAIT_MS = 900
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

  let playTimer: ReturnType<typeof setTimeout> | null = null

  function clearPlayTimer(): void {
    if (playTimer) {
      clearTimeout(playTimer)
      playTimer = null
    }
  }

  function playNext(): void {
    clearPlayTimer()
    clearPreTimer()
    const c = ensureCtx()
    if (!c || !activeTurnId) return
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
      if (frames.length === 0) {
        playNext()
        return
      }
      const buffer = c.createBuffer(1, frames.length, item.sampleRate || c.sampleRate)
      buffer.getChannelData(0).set(frames)
      const src = c.createBufferSource()
      src.buffer = buffer
      src.connect(c.destination)

      let ended = false
      const finishOne = (): void => {
        if (ended) return
        ended = true
        clearPlayTimer()
        if (activeTurnId !== item.turnId) {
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
    if (!activeTurnId || item.turnId !== activeTurnId) {
      dbg(
        '丢弃音频块：' +
          (!activeTurnId
            ? '没有 activeTurnId'
            : 'turnId 不匹配 ' + item.turnId + '≠' + activeTurnId)
      )
      return
    }
    if (queue.length === 0) {
      dbg(
        '收到音频块 seq=' + item.seq + ' bytes=' + item.pcmBase64.length + ' sr=' + item.sampleRate
      )
    }
    queue.push(item)
    bufferedSec += durationSec(item)

    if (playing) return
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
  }

  function reset(): void {
    interrupt()
  }

  return { unlock, begin, push, markSynthDone, interrupt, clearTurn, reset }
}
