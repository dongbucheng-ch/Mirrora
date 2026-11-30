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
  onTranscript?: (text: string, isFinal: boolean) => void
  onError?: (message: string) => void
}

export interface FlushResult {
  text: string
  receivedBytes: number
}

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

let prevHistoryText = ''
let prevRoundLen = 0

let roundBytes = 0

let committedFinals: string[] = []

let currentPartial = ''

let bestText = ''

export async function start(locale = 'zh_CN', evts: AsrEvents = {}): Promise<void> {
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
    const text = String(msg.text ?? '')
    const isFinal = Boolean(msg.isFinal)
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

function appendFinal(text: string): void {
  if (!text) return

  const joined = committedFinals.join('')

  if (!joined) {
    committedFinals.push(text)
    return
  }

  if (text.startsWith(joined)) {
    committedFinals = [text]
    return
  }

  if (joined.includes(text)) return

  const sim = similarity(joined, text)
  if (sim > 0.6) {
    if (text.length >= joined.length) {
      committedFinals = [text]
    }
    return
  }

  const last = committedFinals[committedFinals.length - 1]
  if (last && text.includes(last)) {
    committedFinals[committedFinals.length - 1] = text
    return
  }

  committedFinals.push(text)
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0
  const longer = a.length >= b.length ? a : b
  const shorter = a.length >= b.length ? b : a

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

export async function stopAndFlush(): Promise<FlushResult> {
  if (!ready || !child) {
    return { text: fullText(), receivedBytes: roundBytes }
  }

  write({ type: 'flush' })

  const startedAt = Date.now()
  let stable = 0
  let prev = fullText()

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

  const accumulated = fullText()

  let raw = accumulated
  if (bestText.length > raw.length) {
    console.log('[asr] bestText 兜底：当前 ' + raw.length + ' 字 → 峰值 ' + bestText.length + ' 字')
    raw = bestText
  }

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

  prevHistoryText = accumulated
  prevRoundLen = accumulated.length

  committedFinals = []
  currentPartial = ''
  bestText = ''
  return { text: result, receivedBytes: savedRoundBytes }
}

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
