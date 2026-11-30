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
  onSynthDone: (info: { turnId: string; seq: number }) => broadcast('voice:ttsSynthDone', info),
  onError: (message: string) => broadcast('voice:ttsError', { message })
}

export function registerVoiceIpc(): void {
  void asr.start('zh_CN', asrRelay).catch(() => {})
  void tts.start(ttsRelay).catch(() => {})

  ipcMain.handle('voice:asrStart', (_e, locale?: string) =>
    toResult(async () => {
      await asr.start(locale ?? 'zh_CN', asrRelay)
      return { format: 'int16@16000' }
    })
  )

  ipcMain.on('voice:asrChunk', (_e, input: { pcmBase64: string; sampleRate?: number }) => {
    if (!asr.isReady()) return
    const pcm = Buffer.from(input.pcmBase64, 'base64')
    asr.pushPcm(pcm, input.sampleRate ?? 16000)
  })

  ipcMain.handle('voice:asrStop', () =>
    toResult(async () => {
      const r = await asr.stopAndFlush()
      return { text: r.text, receivedBytes: r.receivedBytes, isFinal: true as const }
    })
  )

  ipcMain.handle('voice:asrWarmup', () =>
    toResult(async () => {
      await asr.start('zh_CN', asrRelay)
      return { ready: asr.isReady() }
    })
  )

  ipcMain.handle('voice:asrIsReady', () => ({ ready: asr.isReady() }))

  ipcMain.handle('voice:asrShutdown', () => {
    asr.shutdown()
  })

  ipcMain.handle('voice:ttsWarmup', () =>
    toResult(async () => {
      await tts.start(ttsRelay)
      return { ready: tts.isReady(), engine: tts.engineName() }
    })
  )

  ipcMain.handle('voice:ttsStatus', () =>
    toResult(async () => {
      return {
        ready: tts.isReady(),
        engine: tts.engineName(),
        error: tts.lastError()
      }
    })
  )

  ipcMain.handle('voice:ttsSpeak', (_e, input: { turnId: string; text: string }) =>
    toResult(async () => tts.speak(input))
  )

  ipcMain.on('voice:ttsPlaybackDone', (_e, input: { turnId: string }) => {
    if (input?.turnId) {
      console.log('[tts] 渲染层播放完成 turnId=' + input.turnId)
      tts.notifyPlaybackDone(input.turnId)
      notifyTtsPlaybackDone(input.turnId)
    }
  })

  ipcMain.on('voice:ttsDebug', (_e, message: string) => {
    console.log('[tts-player] ' + String(message))
  })

  ipcMain.handle('voice:ttsInterrupt', () => {
    tts.interrupt()
    return { interrupted: true as const }
  })
}
