import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { IS_DEV } from '../env'

export interface TtsAudioChunk {
  seq: number
  turnId: string
  pcmBase64: string
  sampleRate: number
}

export interface TtsEvents {
  onAudio?: (chunk: TtsAudioChunk) => void
  onSynthDone?: (info: { turnId: string; seq: number }) => void
  onPhase?: (phase: 'loading' | 'ready' | 'failed', message?: string) => void
  onError?: (message: string) => void
}

function findUp(...parts: string[]): string | null {
  let dir = app.getAppPath()
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, ...parts)
    if (existsSync(candidate)) return candidate
    const parent = join(dir, '..')
    if (parent === dir) break
    dir = parent
  }
  return null
}

function ttsScriptPath(): string | null {
  const override = process.env['MIRRORA_TTS_PATH']
  if (override && existsSync(override)) return override

  if (!IS_DEV) {
    const packed = join(process.resourcesPath, 'tts-local', 'main.py')
    if (existsSync(packed)) return packed
  }

  return findUp('resources', 'tts-local', 'main.py')
}

function dockerEnabled(): boolean {
  const v = process.env['MIRRORA_TTS_DOCKER']
  return v === '1' || v === 'true' || v === 'yes'
}

function dockerImage(): string {
  return process.env['MIRRORA_TTS_DOCKER_IMAGE'] || 'gpt-sovits-arm64:latest'
}

function dockerGsvDir(): string {
  return process.env['MIRRORA_TTS_DOCKER_GSV_DIR'] ?? ''
}

function ttsLocalDir(): string | null {
  const override = process.env['MIRRORA_TTS_DIR']
  if (override && existsSync(override)) return override
  return findUp('resources', 'tts-local')
}

function pythonFor(enginePref: string): string {
  const explicit = process.env['MIRRORA_TTS_PYTHON']
  if (explicit) return explicit

  const candidates: string[] = []
  const cosyEnv = process.env['MIRRORA_COSYVOICE_PYTHON']
  if (cosyEnv) candidates.push(cosyEnv)

  const ttsLocal = ttsLocalDir()
  if (ttsLocal) {
    const openSource = resolve(ttsLocal, '..', '..', '..', '..', 'open-source')
    if (enginePref.startsWith('cosy')) {
      candidates.push(join(openSource, 'cosyvoice-venv', 'bin', 'python'))
    }
    candidates.push(join(openSource, 'GPT-SoVITS', '.venv-local', 'bin', 'python'))
  }

  const found = candidates.find((c) => existsSync(c))
  return found ?? 'python3'
}

let dockerName = ''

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

let currentSeq = 0
let turnChunks = 0
let turnStartedAt = 0
let activeTurnId: string | null = null
let activeBytes = 0
let activeSampleRate = 32000
const synthesizedSeq = new Set<number>()
let watchdog: NodeJS.Timeout | null = null

let presynthTurn: { turnId: string; seq: number } | null = null
let presynthDone = false
let autoPrimed = false
const presynthBuf = new Map<string, TtsAudioChunk[]>()
const presynthBytes = new Map<string, number>()

const WHOLE_UTTERANCE = process.env['MIRRORA_TTS_WHOLE'] !== '0'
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

export function setPlaybackDoneHandler(fn: (turnId: string) => void): void {
  playbackDoneHandler = fn
}

export function isReady(): boolean {
  return ready
}

export type TtsEngine = 'sovits' | 'cosyvoice2' | 'say'

export function engineName(): TtsEngine | null {
  return engineInfo?.engine ?? null
}

let engineInfo: { engine: TtsEngine; sampleRate: number } | null = null

export function lastError(): string | null {
  return failed
}

export async function start(evts: TtsEvents = {}): Promise<void> {
  events = { ...events, ...evts }
  if (child) return

  let proc: ChildProcessWithoutNullStreams

  if (dockerEnabled()) {
    const ttsDir = ttsLocalDir()
    if (!ttsDir) {
      failed = 'Docker 模式：找不到 resources/tts-local 目录'
      throw new Error(failed)
    }
    const gsvDir = dockerGsvDir()
    if (!gsvDir) {
      failed = 'Docker 模式需要设置 MIRRORA_TTS_DOCKER_GSV_DIR（GPT-SoVITS 源码目录）'
      throw new Error(failed)
    }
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
        dockerImage()
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] }
    )
  } else {
    const script = ttsScriptPath()
    if (!script) {
      failed = '找不到 resources/tts-local/main.py'
      throw new Error(failed)
    }
    const enginePref = (process.env['MIRRORA_TTS_ENGINE'] || '').toLowerCase()
    const python = pythonFor(enginePref)
    if (python !== 'python3' && !existsSync(python)) {
      failed = `找不到 TTS 解释器 ${python}`
      throw new Error(failed)
    }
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
          msg.engine === 'sovits' || msg.engine === 'cosyvoice2'
            ? (msg.engine as TtsEngine)
            : 'say',
        sampleRate: Number(msg.sampleRate ?? 32000)
      }
      console.log(
        `[tts] 就绪 engine=${engineInfo.engine} sr=${engineInfo.sampleRate} voice=${String(msg.voice ?? '')}`
      )
      events.onPhase?.('ready', engineInfo.engine)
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
      if (seq !== currentSeq || !activeTurnId) return
      const pcm = String(msg.pcm ?? '')
      activeBytes += Math.floor((pcm.length * 3) / 4)
      turnChunks += 1
      if (turnChunks === 1) {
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
      if (WHOLE_UTTERANCE) {
        heldChunks.push(chunk)
        return
      }
      events.onAudio?.(chunk)
      return
    }

    case 'done': {
      const seq = Number(msg.seq ?? 0)
      if (presynthTurn && seq === presynthTurn.seq && !activeTurnId) {
        presynthDone = true
        console.log(
          '[tts] 预合成结束 seq=' +
            seq +
            ' 缓冲 ' +
            (presynthBuf.get(presynthTurn.turnId)?.length ?? 0) +
            ' 块'
        )
        return
      }
      if (seq !== currentSeq || !activeTurnId) return
      synthesizedSeq.add(seq)
      console.log(
        '[tts] 合成结束 seq=' +
          seq +
          ' 共 ' +
          turnChunks +
          ' 块 / ' +
          Math.round(activeBytes / 1024) +
          'KB'
      )
      const turnId = activeTurnId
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
        if (activeTurnId) finishGeneration(activeTurnId)
      }
      return
    }

    default:
      return
  }
}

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

function finishGeneration(turnId: string): void {
  if (watchdog) {
    clearTimeout(watchdog)
    watchdog = null
  }
  currentSeq = -1
  activeTurnId = null
  activeBytes = 0
  heldChunks = []
  playbackDoneHandler?.(turnId)
}

export function notifyPlaybackDone(turnId: string): void {
  if (!activeTurnId || activeTurnId !== turnId) return
  finishGeneration(turnId)
}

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
      '[tts] 接管预合成 seq=' +
        seq +
        ' 已有 ' +
        buffered.length +
        ' 块 / ' +
        Math.round(bytes / 1024) +
        'KB'
    )
    if (WHOLE_UTTERANCE) {
      heldChunks.push(...buffered)
    } else {
      for (const chunk of buffered) events.onAudio?.(chunk)
    }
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
  return { spoken: true, seq, estimatedMs: Math.max(1500, text.length * 200) }
}

export function presynth(turnId: string, text: string): void {
  const t = (text ?? '').trim()
  if (!t || !ready || activeTurnId) return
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

export function appendSynth(turnId: string, text: string): void {
  const t = (text ?? '').trim()
  if (!t || !presynthTurn || presynthTurn.turnId !== turnId) return
  write({
    type: 'synthesize',
    seq: presynthTurn.seq,
    text: t,
    speed: 1.0,
    final: false,
    head: false
  })
}

export function endSynth(turnId: string): void {
  if (!presynthTurn || presynthTurn.turnId !== turnId) return
  write({ type: 'synth_end', seq: presynthTurn.seq })
}

export function dropPresynth(turnId?: string): void {
  if (!presynthTurn) return
  if (turnId && presynthTurn.turnId !== turnId) return
  presynthBuf.delete(presynthTurn.turnId)
  presynthBytes.delete(presynthTurn.turnId)
  presynthTurn = null
  presynthDone = false
}

export function prime(text = '你好。'): void {
  if (!ready || activeTurnId || presynthTurn) return
  console.log('[tts] 预热合成（音频丢弃，只为把首帧初始化付掉）')
  write({ type: 'synthesize', seq: currentSeq, text, speed: 1.0 })
}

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
  } catch {}
  child?.kill()
  child = null
  ready = false
}

function write(obj: Record<string, unknown>): void {
  if (!child?.stdin.writable) return
  child.stdin.write(JSON.stringify(obj) + '\n')
}
