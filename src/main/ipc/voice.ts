/**
 * 语音相关 IPC。
 *
 * 职责分界：
 *   renderer 采集麦克风 + 编码 Int16LE PCM（useRecorder.ts）
 *   main     把 PCM 转给 asr-local 子进程并回收 transcript（voice/asr.ts）
 *
 * 为什么 PCM 用 base64 传：
 *   asr-local 的协议本身就是 base64，省一次转换。
 *   16k/16bit 一秒 32KB，base64 后 43KB，IPC 完全无压力。
 */
import { ipcMain, webContents } from 'electron'
import type { Result } from '../../shared/ipc'
import * as asr from '../voice/asr'
import * as tts from '../voice/tts'
import { notifyTtsPlaybackDone } from '../interview/runner'

function toResult<T>(fn: () => Promise<T> | T): Promise<Result<T>> {
  return Promise.resolve()
    .then(fn)
    .then(
      (data): Result<T> => ({ ok: true, data }),
      (err): Result<T> => {
        const e = err as { code?: string; message?: string }
        return { ok: false, code: e.code ?? 'INTERNAL', message: e.message ?? String(err) }
      }
    )
}

function broadcast(channel: string, payload: unknown): void {
  for (const wc of webContents.getAllWebContents()) {
    if (!wc.isDestroyed()) wc.send(channel, payload)
  }
}

/*
 * 子进程 → 渲染层的中继回调。
 *
 * 必须**尽早**并进引擎（见下方 registerVoiceIpc 里的预热调用）：
 * 它们是音频与实时字幕到界面的唯一出口。曾经只在 warmup handler 注册，
 * 而引擎已被启动预热过、warmup 命中「已就绪」直接 return ——
 * 回调根本没挂上，结果是合成在跑、界面一句都收不到。
 */
const asrRelay = {
  onPhase: (phase: string, message?: string) => broadcast('voice:asrPhase', { phase, message }),
  onTranscript: (text: string, isFinal: boolean) =>
    broadcast('voice:asrTranscript', { text, isFinal }),
  onError: (message: string) => broadcast('voice:asrError', { message })
}

const ttsRelay = {
  onPhase: (phase: string, message?: string) => broadcast('voice:ttsPhase', { phase, message }),
  onAudio: (c: { seq: number; turnId: string; pcmBase64: string; sampleRate: number }) =>
    broadcast('voice:ttsAudio', c),
  onSynthDone: (info: { turnId: string; seq: number }) =>
    broadcast('voice:ttsSynthDone', info),
  onError: (message: string) => broadcast('voice:ttsError', { message })
}

export function registerVoiceIpc(): void {
  // 立刻补挂中继回调（start 是合并语义：已启动时只更新回调，不重复 spawn）
  void asr.start('zh_CN', asrRelay).catch(() => {})
  void tts.start(ttsRelay).catch(() => {})

  ipcMain.handle('voice:asrStart', (_e, locale?: string) =>
    toResult(async () => {
      await asr.start(locale ?? 'zh_CN', asrRelay)
      return { format: 'int16@16000' }
    })
  )

  /**
   * 送音频（流式，每秒约 10 次）。
   *
   * 用 ipcMain.on（单向）而不是 handle：
   *   流式模式下每秒 10 次调用，handle 的请求-响应往返纯属浪费。
   *   调用方不需要结果 —— 未就绪时静默丢弃，
   *   用户会在 flush 时看到空结果，比每块都报错更安静。
   *
   * 注意：必须与 preload 的 ipcRenderer.send 配套。
   *   曾经这里写成 handle 而 preload 用 send，两边不匹配 →
   *   消息被静默丢弃，日志里一条 pushPcm 都没有（踩过）。
   */
  ipcMain.on('voice:asrChunk', (_e, input: { pcmBase64: string; sampleRate?: number }) => {
    if (!asr.isReady()) return
    const pcm = Buffer.from(input.pcmBase64, 'base64')
    asr.pushPcm(pcm, input.sampleRate ?? 16000)
  })

  ipcMain.handle('voice:asrStop', () =>
    toResult(async () => {
      const r = await asr.stopAndFlush()
      // receivedBytes 给渲染层与本地 sentBytes 对比，定位吞字发生在哪一段
      return { text: r.text, receivedBytes: r.receivedBytes, isFinal: true as const }
    })
  )

  /**
   * 预热。
   *
   * 注意：**不要吞错**。
   *   之前的写法是 `catch { return { ready: false } }`，
   *   结果启动失败时用户只看到按钮灰着，终端一条日志都没有，
   *   排查时完全瞎猜（踩过一次）。
   *   现在把真实错误带出去，界面能显示具体原因，终端也有记录。
   */
  ipcMain.handle('voice:asrWarmup', () =>
    toResult(async () => {
      // 无论是否就绪都调一次：start 是合并语义，已启动时只补回调。
      // 早退会跳过回调注册 —— 字幕与音频就永远到不了界面。
      await asr.start('zh_CN', asrRelay)
      return { ready: asr.isReady() }
    })
  )

  /** 查询就绪状态。主进程启动时已预热，渲染层挂载时问一次即可。 */
  ipcMain.handle('voice:asrIsReady', () => ({ ready: asr.isReady() }))

  ipcMain.handle('voice:asrShutdown', () => {
    asr.shutdown()
  })

  /* ---------------- TTS（面试官播报） ---------------- */

  /**
   * 预热 / 重试启动 TTS 子进程。
   *
   * 与 asrWarmup 同样的教训：**不要吞错**。
   *   之前 catch 掉只返回 { ready: false }，用户只看到面试官不出声，
   *   终端一条线索都没有，只能瞎猜是模型没配还是 python 没装。
   */
  ipcMain.handle('voice:ttsWarmup', () =>
    toResult(async () => {
      // 同上：不早退，合并回调才是这里的真正职责
      await tts.start(ttsRelay)
      return { ready: tts.isReady(), engine: tts.engineName() }
    })
  )

  /** 当前语音引擎状态（渲染层据此显示"胡桃音色"还是降级为系统音色） */
  ipcMain.handle('voice:ttsStatus', () =>
    toResult(async () => {
      return {
        ready: tts.isReady(),
        engine: tts.engineName(),
        error: tts.lastError()
      }
    })
  )

  /**
   * 合成并推流（渲染层调用）。
   *
   * 不需要等待结果 —— 音频是走 voice:ttsAudio 事件流回来的，
   * 这里的返回值只表达"有没有真的开始说"（false = 引擎不可用）。
   */
  ipcMain.handle('voice:ttsSpeak', (_e, input: { turnId: string; text: string }) =>
    toResult(async () => tts.speak(input))
  )

  /**
   * 播放完成 ack。
   *
   * 由渲染层用 useVoicePlayer 在队列放空时调用 —— 这是
   * "面试官念完题 → 麦克风解锁"的唯一触发源。
   *
   * 为什么用 on 而不是 handle：这是单向确认，没有返回值需求，
   * 而且会被高频调用（每题一次），省一次 IPC 往返。
   */
  ipcMain.on('voice:ttsPlaybackDone', (_e, input: { turnId: string }) => {
    if (input?.turnId) {
      console.log('[tts] 渲染层播放完成 turnId=' + input.turnId)
      // 先关引擎侧的世（清看门狗、复位 seq），再推状态机。
      // 顺序不能反：finishGeneration 内部还会回调 playbackDoneHandler，
      // 状态机那边按 turnId 反查会话、重复 ack 是幂等的。
      tts.notifyPlaybackDone(input.turnId)
      notifyTtsPlaybackDone(input.turnId)
    }
  })

  /**
   * 渲染层诊断通道。
   * 播放链路横跨 main / IPC / renderer，渲染层的 console 在终端里看不到，
   * "不出声"时靠这条把关键节点打到主进程日志。
   */
  ipcMain.on('voice:ttsDebug', (_e, message: string) => {
    console.log('[tts-player] ' + String(message))
  })

  /** 抢话：候选人按下麦克风时掐掉面试官 */
  ipcMain.handle('voice:ttsInterrupt', () => {
    tts.interrupt()
    return { interrupted: true as const }
  })
}
