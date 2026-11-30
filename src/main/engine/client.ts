/**
 * Python 本地引擎客户端。
 *
 * 职责：
 *   1. spawn Python 子进程（开发期 python -m app，打包期 PyInstaller 产物）
 *   2. 行缓冲 —— 一个 JSON 可能被切成多次 data 事件，必须自己拼
 *   3. id 分发 —— 并发请求各等各的
 *   4. 进度事件转发 —— 与响应同 id，靠 event 字段区分
 *   5. 崩溃重启 —— 但绝不静默重放请求
 *
 * 设计参考 shiping-asr-local/patches/local-asr.js 的 spawn + 行缓冲写法，
 * 那份代码已经在真机上验证过。
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { app } from 'electron'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { IS_DEV } from '../env'
import type {
  ParamsOf,
  ResultOf,
  EngineErrorCode,
  EngineMessage,
  EngineMethodName
} from '../../shared/engine'

/* ---------------- 错误 ---------------- */

export class EngineError extends Error {
  readonly code: EngineErrorCode

  constructor(code: EngineErrorCode, message: string) {
    super(message)
    this.name = 'EngineError'
    this.code = code
  }
}

/* ---------------- 状态 ---------------- */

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

/** 连续崩溃超过这个次数就停止重启，进入降级态 */
const MAX_CRASH_RESTARTS = 3
/** 崩溃后等多久重启 */
const RESTART_DELAY_MS = 200
/** 默认请求超时 */
const DEFAULT_TIMEOUT_MS = 30_000
/** 入库等长任务给更久的超时 */
export const LONG_TIMEOUT_MS = 300_000

/* ---------------- 启动 ---------------- */

/**
 * 判定"是否走打包产物"。
 *
 * 为什么不能只看 app.isPackaged：
 *   npm run dev 用的是 .dev-app/mirrora.app（scripts/ensure-dev-app.sh 造的），
 *   在 Electron 看来那是一个带 Resources 的 .app bundle，isPackaged 为 true。
 *   于是它会去找 <Resources>/mirrora-engine —— 而开发期那个文件不存在。
 *   结果：开发模式下引擎永远起不来，界面上所有数据都是空。
 *
 * 正确的判据是「PyInstaller 产物是否真的存在」：
 *   存在 → 用它（发布后的正常路径）
 *   不存在 → 退回 python -m app（开发期）
 *
 * MIRRORA_ENGINE_PATH 环境变量用于强制指定，方便调试。
 */
function packagedEnginePath(): string | null {
  const override = process.env.MIRRORA_ENGINE_PATH
  if (override) return override

  // 判据是「PyInstaller 产物是否真的存在」，不是 app.isPackaged。
  // 开发期从 .dev-app bundle 启动时 isPackaged 为 true，见 src/main/env.ts。
  if (IS_DEV) return null

  const exe = join(process.resourcesPath, 'mirrora-engine')
  return existsSync(exe) ? exe : null
}

function pythonCommand(): { cmd: string; args: string[]; cwd: string } {
  const packaged = packagedEnginePath()
  if (packaged) {
    return { cmd: packaged, args: [], cwd: process.resourcesPath }
  }

  // 开发期：仓库根的 .venv + backend 目录。
  //
  // app.getAppPath() 在 .dev-app bundle 下返回的是 Resources/app.asar，
  // 不是仓库根 —— 所以再往上找到含 backend/.venv 的那层。
  const repoRoot = findRepoRoot()
  const backendDir = join(repoRoot, 'backend')
  const venvPython = join(repoRoot, '.venv', 'bin', 'python')
  return { cmd: venvPython, args: ['-m', 'app'], cwd: backendDir }
}

/**
 * 从当前 app 路径向上找仓库根（含 backend/ 与 .venv/ 的那一层）。
 *
 * 为什么要"向上找"而不是写死：
 *   开发期 getAppPath() → .dev-app/mirrora.app/Contents/Resources/app.asar
 *   这个路径下没有 backend/。必须回溯到仓库根才能拿到 .venv。
 *   打包后走 packagedEnginePath 分支，不会到这里。
 */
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
  // 兜底：回到 app 路径，让错误信息指向真正尝试的位置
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
      // 行缓冲：一次 data 可能是半行，也可能是多行
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim()
        buffer = buffer.slice(idx + 1)
        if (line) handleLine(line)
      }
    })

    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', (chunk: string) => {
      // Python 的结构化日志走 stderr，原样转给主进程日志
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
      // 进行中的请求全部失败 —— 绝不静默重放（入库重放会造重复数据）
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

    // 进程起来就算成功（协议层是懒的，没有握手）
    setTimeout(() => resolve(), 150)
  })

  return starting
}

/* ---------------- 消息处理 ---------------- */

function handleLine(line: string): void {
  let msg: EngineMessage
  try {
    msg = JSON.parse(line) as EngineMessage
  } catch {
    console.error('[engine] 非 JSON 输出，已忽略：', line.slice(0, 200))
    return
  }

  const id = msg.id === null ? '' : String(msg.id)
  const p = pending.get(id)
  if (!p) return

  if ('event' in msg) {
    // 中间事件：不消费 pending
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

/* ---------------- 调用 ---------------- */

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

/* ---------------- 生命周期 ---------------- */

export async function stop(): Promise<void> {
  if (!child) return
  const proc = child
  child = null
  proc.stdin.end()
  proc.kill('SIGTERM')

  // 给它 1 秒体面退出，否则强杀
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

/** 自检：确认引擎能应答。启动时调一次。 */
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
