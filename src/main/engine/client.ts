import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { app } from 'electron'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { IS_DEV } from '../env'
import { ENGINE_METHODS } from '../../shared/engine'
import { isEngineMessage } from './shape'
import type {
  ParamsOf,
  ResultOf,
  EngineErrorCode,
  EngineMessage,
  EngineMethodName
} from '../../shared/engine'

export class EngineError extends Error {
  readonly code: EngineErrorCode

  constructor(code: EngineErrorCode, message: string) {
    super(message)
    this.name = 'EngineError'
    this.code = code
  }
}

interface Pending {
  resolve: (value: unknown) => void
  reject: (err: Error) => void
  timer: NodeJS.Timeout
  onProgress?: (p: unknown) => void
}

let child: ChildProcessWithoutNullStreams | null = null
let buffer = ''
let seq = 0
let crashCount = 0
let starting: Promise<void> | null = null

const pending = new Map<string, Pending>()

const MAX_CRASH_RESTARTS = 3
const RESTART_DELAY_MS = 200
const DEFAULT_TIMEOUT_MS = 30_000
export const LONG_TIMEOUT_MS = 300_000

function packagedEnginePath(): string | null {
  const override = process.env.MIRRORA_ENGINE_PATH
  if (override) return override

  if (IS_DEV) return null

  const exe = join(process.resourcesPath, 'mirrora-engine')
  return existsSync(exe) ? exe : null
}

function pythonCommand(): { cmd: string; args: string[]; cwd: string } {
  const packaged = packagedEnginePath()
  if (packaged) {
    return { cmd: packaged, args: [], cwd: process.resourcesPath }
  }

  const repoRoot = findRepoRoot()
  const backendDir = join(repoRoot, 'backend')
  const venvPython = join(repoRoot, '.venv', 'bin', 'python')
  return { cmd: venvPython, args: ['-m', 'app'], cwd: backendDir }
}

function findRepoRoot(): string {
  let dir = app.getAppPath()
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(dir, 'backend')) && existsSync(join(dir, '.venv'))) {
      return dir
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return app.getAppPath()
}

export function isAvailable(): boolean {
  return child !== null && !child.killed
}

export async function start(): Promise<void> {
  if (child) return
  if (starting) return starting

  starting = new Promise<void>((resolve, reject) => {
    const { cmd, args, cwd } = pythonCommand()

    let proc: ChildProcessWithoutNullStreams
    try {
      proc = spawn(cmd, args, {
        cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, PYTHONUNBUFFERED: '1' }
      })
    } catch (err) {
      starting = null
      reject(new EngineError('INTERNAL', `无法启动 Python：${String(err)}`))
      return
    }

    child = proc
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
        if (line.trim()) console.log('[engine]', line)
      }
    })

    proc.on('error', (err) => {
      starting = null
      reject(new EngineError('INTERNAL', `引擎进程错误：${err.message}`))
    })

    proc.on('exit', (code, signal) => {
      child = null
      starting = null
      for (const [id, p] of pending) {
        clearTimeout(p.timer)
        p.reject(new EngineError('INTERNAL', `引擎已退出（code=${code} signal=${signal}）`))
        pending.delete(id)
      }

      if (code !== 0 && crashCount < MAX_CRASH_RESTARTS) {
        crashCount += 1
        console.warn(`[engine] 异常退出，第 ${crashCount} 次重启`)
        setTimeout(() => void start().catch(() => {}), RESTART_DELAY_MS)
      } else if (crashCount >= MAX_CRASH_RESTARTS) {
        console.error('[engine] 连续崩溃次数过多，停止重启')
      }
    })

    setTimeout(() => resolve(), 150)
  })

  return starting
}

function handleLine(line: string): void {
  let raw: unknown
  try {
    raw = JSON.parse(line)
  } catch {
    console.error('[engine] 非 JSON 输出，已忽略：', line.slice(0, 200))
    return
  }

  if (!isEngineMessage(raw)) {
    console.error('[engine] 消息形状不合契约，已忽略：', line.slice(0, 200))
    return
  }
  const msg: EngineMessage = raw

  const id = msg.id === null ? '' : String(msg.id)
  const p = pending.get(id)
  if (!p) return

  if ('event' in msg) {
    p.onProgress?.(msg.progress)
    return
  }

  clearTimeout(p.timer)
  pending.delete(id)

  if (msg.ok) {
    p.resolve(msg.data)
  } else {
    p.reject(new EngineError(msg.error.code, msg.error.message))
  }
}

export interface CallOptions {
  timeoutMs?: number
  onProgress?: (p: unknown) => void
}

export async function call<M extends EngineMethodName>(
  method: M,
  params: ParamsOf<M>,
  options: CallOptions = {}
): Promise<ResultOf<M>> {
  await start()
  if (!child) {
    throw new EngineError('INTERNAL', '引擎未启动')
  }

  const id = String(++seq)
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

  return new Promise<ResultOf<M>>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new EngineError('INTERNAL', `请求超时 ${timeoutMs}ms：${method}`))
    }, timeoutMs)

    pending.set(id, {
      resolve: resolve as (v: unknown) => void,
      reject,
      timer,
      onProgress: options.onProgress
    })

    const line = JSON.stringify({ id, method, params }) + '\n'
    child!.stdin.write(line)
  })
}

export async function stop(): Promise<void> {
  if (!child) return
  const proc = child
  child = null
  proc.stdin.end()
  proc.kill('SIGTERM')

  await new Promise<void>((resolve) => {
    const t = setTimeout(() => {
      if (!proc.killed) proc.kill('SIGKILL')
      resolve()
    }, 1000)
    proc.on('exit', () => {
      clearTimeout(t)
      resolve()
    })
  })
}

export interface ContractMismatch {
  onlyInTs: string[]
  onlyInPython: string[]
}

export async function verifyContract(): Promise<ContractMismatch | null> {
  const res = await call('engine.manifest', {})
  const python = new Set(res.methods)
  const ts = new Set<string>(ENGINE_METHODS)
  const onlyInTs = [...ts].filter((m) => !python.has(m)).sort()
  const onlyInPython = [...python].filter((m) => !ts.has(m)).sort()
  if (onlyInTs.length === 0 && onlyInPython.length === 0) return null
  return { onlyInTs, onlyInPython }
}

export async function healthCheck(): Promise<boolean> {
  try {
    await call('ping', {})
    console.log('[engine] 连通性检查通过')
    return true
  } catch (err) {
    console.error('[engine] 自检失败：', err)
    return false
  }
}
