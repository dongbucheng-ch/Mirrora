import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type { Result } from '../shared/ipc'
import type { DimensionScore, DocKind, RetrievedChunk } from '../shared/engine'

/** 与 src/main/engine/doc.ts 的 DocumentMeta 对应 */
export interface DocumentMeta {
  id: string
  kind: DocKind
  filename: string
  mime: string | null
  bytes: number
  charCount: number
  chunkCount: number
  status: 'pending' | 'parsing' | 'chunking' | 'indexing' | 'ready' | 'failed'
  error: string | null
  createdAt: string
}

export interface ProfileSummary {
  id: string
  name: string
  targetRole: string | null
  createdAt: string
  updatedAt: string
  hasJd: boolean
  resumeCount: number
  qaCount: number
}

export interface DocProgressEvent {
  path: string
  status: string
  /** 0-100 */
  progress: number
}

export interface PublicLlmConfig {
  baseUrl: string
  modelChat: string
  modelScore: string
  thinkingChat: 'disabled' | 'low' | 'high' | 'max'
  thinkingScore: 'disabled' | 'low' | 'high' | 'max'
  hasApiKey: boolean
}

export interface LlmConfigInput {
  baseUrl: string
  apiKey: string
  modelChat: string
  modelScore: string
  thinkingChat: 'disabled' | 'low' | 'high' | 'max'
  thinkingScore: 'disabled' | 'low' | 'high' | 'max'
}

/** 面试事件（docs/03 §3 的 SessionEvent 子集，实现到了哪就放哪） */
export type SessionEventPayload =
  | { type: 'session:ready'; sessionId: string; plannedTurns: number; phase: string }
  | { type: 'phase:changed'; phase: string; label: string }
  | {
      type: 'question:start'
      turnId: string
      idx: number
      phase: string
      text: string
      speaking: boolean
    }
  | { type: 'question:done'; turnId: string }
  | { type: 'tts:started'; turnId: string }
  | { type: 'tts:finished'; turnId: string }
  | { type: 'listening:on'; turnId: string }
  | { type: 'listening:off'; turnId: string; reason: 'released' | 'timeout' | 'cancel' }
  | { type: 'answer:committed'; turnId: string; text: string; source: 'voice' | 'text' }
  | { type: 'turn:scored'; turnId: string }
  | { type: 'followup:planned'; turnId: string; depth: number }
  | { type: 'session:finished'; sessionId: string; reportId: string }
  | { type: 'session:error'; code: string; message: string; recoverable: boolean }
  | { type: 'notice'; level: 'info' | 'warn' | 'error'; message: string }

/**
 * 渲染层可用的白名单 API。
 * 只暴露有明确契约的方法，不要 open 整个 ipcRenderer。
 */
const api = {
  /* ---------------- 窗口 ---------------- */

  /**
   * 填充屏幕开关。
   *
   *   setFullScreen(true)       → macOS 新建 Space，切走当前桌面，菜单栏消失
   *   setSimpleFullScreen(true) → 铺满当前显示器，留在原 Space，顶边唤出菜单栏
   * 后者才是"填充"而不是"全屏"。
   */
  setFillScreen(on: boolean): Promise<{ ok: boolean; on: boolean }> {
    return ipcRenderer.invoke('window:fillScreen', on)
  },

  getFillScreen(): Promise<{ on: boolean }> {
    return ipcRenderer.invoke('window:getFillScreen')
  },

  onFillScreenChange(cb: (on: boolean) => void): () => void {
    const h = (_e: unknown, on: boolean): void => cb(on)
    ipcRenderer.on('window:fillScreenChanged', h)
    return () => ipcRenderer.off('window:fillScreenChanged', h)
  },

  /* ---------------- engine（Python 本地引擎） ---------------- */

  enginePing(): Promise<Result<{ pong: true }>> {
    return ipcRenderer.invoke('engine:ping')
  },

  engineMigrate(dbPath: string): Promise<Result<{ userVersion: number; tables: string[] }>> {
    return ipcRenderer.invoke('engine:migrate', dbPath)
  },

  engineIsAvailable(): Promise<boolean> {
    return ipcRenderer.invoke('engine:isAvailable')
  },

  /* ---------------- dialog ---------------- */

  /** 打开文件选择框，返回绝对路径数组。用户取消时返回空数组。 */
  pickFiles(): Promise<Result<{ paths: string[] }>> {
    return ipcRenderer.invoke('dialog:pickFiles')
  },

  /** 开发期调试：把渲染层的 console.log 转到主进程终端 */
  __engineLog(line: string): void {
    ipcRenderer.send('debug:rendererLog', line)
  },

  /* ---------------- profile（档案 = 一次求职准备） ---------------- */

  /** 返回裸数组 —— docs/03 §2 契约 */
  profileList(): Promise<Result<ProfileSummary[]>> {
    return ipcRenderer.invoke('profile:list')
  },

  /** 返回裸对象 —— docs/03 §2 契约 */
  profileCreate(input: { name: string; targetRole?: string }): Promise<Result<ProfileSummary>> {
    return ipcRenderer.invoke('profile:create', input)
  },

  /** 返回裸对象 —— docs/03 §2 契约 */
  profileUpdate(input: {
    id: string
    name?: string
    targetRole?: string
  }): Promise<Result<ProfileSummary>> {
    return ipcRenderer.invoke('profile:update', input)
  },

  /** 删除档案，级联删除其文档、切片、题库与会话 */
  profileDelete(profileId: string): Promise<Result<{ deleted: true }>> {
    return ipcRenderer.invoke('profile:delete', profileId)
  },

  /* ---------------- doc ---------------- */

  /** 返回裸数组 —— docs/03 §2 契约 */
  docList(profileId: string): Promise<Result<DocumentMeta[]>> {
    return ipcRenderer.invoke('doc:list', profileId)
  },

  docIngest(input: {
    profileId: string
    kind: DocKind
    paths: string[]
  }): Promise<Result<{ jobIds: string[] }>> {
    return ipcRenderer.invoke('doc:ingest', input)
  },

  docDelete(documentId: string): Promise<Result<{ deleted: true }>> {
    return ipcRenderer.invoke('doc:delete', documentId)
  },

  docPreview(documentId: string): Promise<Result<{ chars: string[]; chunkCount: number }>> {
    return ipcRenderer.invoke('doc:preview', documentId)
  },

  /** 订阅入库进度。返回取消订阅函数。 */
  onDocProgress(cb: (e: DocProgressEvent) => void): () => void {
    const h = (_e: unknown, payload: DocProgressEvent): void => cb(payload)
    ipcRenderer.on('doc:progress', h)
    return () => ipcRenderer.off('doc:progress', h)
  },

  /* ---------------- retrieval ---------------- */

  retrievalSearch(input: {
    profileId: string
    query: string
    kinds?: DocKind[]
    topK?: number
  }): Promise<Result<{ chunks: RetrievedChunk[] }>> {
    return ipcRenderer.invoke('retrieval:search', input)
  },

  /* ---------------- scoring ---------------- */

  /** 证据校验。作废的维度会带 invalid:true。 */
  validateEvidence(input: {
    answer: string
    dimensions: DimensionScore[]
    baseChunks?: { id: string; text: string }[]
    qaAnswer?: string | null
  }): Promise<
    Result<{
      dimensions: (DimensionScore & { invalid?: boolean })[]
      dropped: { quote: string; reason: string }[]
      turnFailed: boolean
    }>
  > {
    return ipcRenderer.invoke('scoring:validateEvidence', input)
  },

  /* ---------------- session（面试会话） ---------------- */

  /** 开始面试。立即返回 sessionId，后续进展走 onSessionEvent。 */
  sessionStart(input: {
    profileId: string
    preset: 'quick' | 'standard'
    followupLevel: 'gentle' | 'standard' | 'pressure'
    withVoice: boolean
  }): Promise<Result<{ sessionId: string }>> {
    return ipcRenderer.invoke('session:start', input)
  },

  sessionAnswer(input: {
    sessionId: string
    text: string
    source: 'voice' | 'text'
  }): Promise<Result<{ accepted: true }>> {
    return ipcRenderer.invoke('session:answer', input)
  },

  sessionSkip(input: { sessionId: string }): Promise<Result<{ accepted: true }>> {
    return ipcRenderer.invoke('session:skip', input)
  },

  /**
   * 按下麦克风（PTT_DOWN）。
   *
   * 正常状态下只用来告诉状态机"用户按下了"（防双击计时）；
   * 面试官还在念题时按下，状态机据此推进到 listening 并掐掉播报（抢话）。
   */
  sessionPttDown(input: {
    sessionId: string
  }): Promise<Result<{ accepted: true; state: string | null }>> {
    return ipcRenderer.invoke('session:pttDown', input)
  },

  sessionEnd(input: {
    sessionId: string
    reason: 'user' | 'completed'
  }): Promise<Result<{ reportId: string }>> {
    return ipcRenderer.invoke('session:end', input)
  },

  /** 订阅面试事件流。返回取消订阅函数。 */
  onSessionEvent(cb: (e: SessionEventPayload) => void): () => void {
    const h = (_e: unknown, payload: SessionEventPayload): void => cb(payload)
    ipcRenderer.on('session:event', h)
    return () => ipcRenderer.off('session:event', h)
  },

  /* ---------------- LLM 设置 ---------------- */

  /** 注意：永不返回 apiKey，只有 hasApiKey */
  settingsGetLlm(): Promise<Result<PublicLlmConfig>> {
    return ipcRenderer.invoke('settings:getLlm')
  },

  settingsSetLlm(patch: Partial<LlmConfigInput>): Promise<Result<PublicLlmConfig>> {
    return ipcRenderer.invoke('settings:setLlm', patch)
  },

  settingsClearKey(): Promise<Result<{ cleared: true }>> {
    return ipcRenderer.invoke('settings:clearKey')
  },

  /* ---------------- voice（语音） ---------------- */

  /** 启动 ASR。首次可能要下载语言模型，进度走 onAsrPhase。 */
  asrStart(locale?: string): Promise<Result<{ format: string }>> {
    return ipcRenderer.invoke('voice:asrStart', locale)
  },

  /** 预热：进入面试页时先启动，省得第一次按住说话等 3 秒 */
  asrWarmup(): Promise<Result<{ ready: boolean }>> {
    return ipcRenderer.invoke('voice:asrWarmup')
  },

  /** 查询 ASR 是否已就绪（主进程启动时已预热） */
  asrIsReady(): Promise<{ ready: boolean }> {
    return ipcRenderer.invoke('voice:asrIsReady')
  },

  /**
   * 送一段 PCM（Int16LE mono 的 base64）。
   *
   * 单向发送（send 而不是 invoke）：流式模式下每秒 10 次，
   * 不需要返回值，省掉请求-响应的往返开销。
   */
  asrChunk(input: { pcmBase64: string; sampleRate?: number }): void {
    ipcRenderer.send('voice:asrChunk', input)
  },

  /** 停止并取回最终文本。内部会 flush，避免下一题串上下文。 */
  asrStop(): Promise<Result<{ text: string; receivedBytes: number; isFinal: true }>> {
    return ipcRenderer.invoke('voice:asrStop')
  },

  /** 订阅识别阶段（starting / asset-download / ready / failed） */
  onAsrPhase(cb: (e: { phase: string; message?: string }) => void): () => void {
    const h = (_e: unknown, payload: { phase: string; message?: string }): void => cb(payload)
    ipcRenderer.on('voice:asrPhase', h)
    return () => ipcRenderer.off('voice:asrPhase', h)
  },

  /** 订阅识别结果（isFinal=false 是实时上屏，true 是定稿） */
  onAsrTranscript(cb: (e: { text: string; isFinal: boolean }) => void): () => void {
    const h = (_e: unknown, payload: { text: string; isFinal: boolean }): void => cb(payload)
    ipcRenderer.on('voice:asrTranscript', h)
    return () => ipcRenderer.off('voice:asrTranscript', h)
  },

  onAsrError(cb: (e: { message: string }) => void): () => void {
    const h = (_e: unknown, payload: { message: string }): void => cb(payload)
    ipcRenderer.on('voice:asrError', h)
    return () => ipcRenderer.off('voice:asrError', h)
  },

  /* ---------------- TTS（面试官播报） ---------------- */

  /** 预热 / 重试启动语音引擎。失败时把真实错误带出去，别吞。 */
  ttsWarmup(): Promise<Result<{ ready: boolean; engine: 'sovits' | 'cosyvoice2' | 'say' | null }>> {
    return ipcRenderer.invoke('voice:ttsWarmup')
  },

  /** 引擎状态：渲染层据此显示音色来源（胡桃 / 系统降级） */
  ttsStatus(): Promise<
    Result<{ ready: boolean; engine: 'sovits' | 'cosyvoice2' | 'say' | null; error: string | null }>
  > {
    return ipcRenderer.invoke('voice:ttsStatus')
  },

  /**
   * 合成并推流。
   *
   * 返回值只表达"有没有真的开始说"：false 表示没有语音引擎，
   * 此时主进程会走 600ms 兜底解锁麦克风，界面不需要额外处理。
   */
  ttsSpeak(input: {
    turnId: string
    text: string
  }): Promise<Result<{ spoken: boolean; seq: number; estimatedMs: number }>> {
    return ipcRenderer.invoke('voice:ttsSpeak', input)
  },

  /** 抢话：掐掉还在念的面试官 */
  ttsInterrupt(): Promise<Result<{ interrupted: true }>> {
    return ipcRenderer.invoke('voice:ttsInterrupt')
  },

  /**
   * 播放完成回执。
   *
   * 单向发送：这是状态机 asking → listening 的唯一触发源，
   * 渲染层播完队列后立刻发，不能等"用户做了什么"。
   */
  ttsPlaybackDone(input: { turnId: string }): void {
    ipcRenderer.send('voice:ttsPlaybackDone', input)
  },

  /**
   * 渲染层诊断日志（单向发送，主进程打到终端）。
   *
   * 为什么需要：播放链路横跨 main（合成）/ IPC / renderer（AudioContext），
   * 渲染层的 console 在 electron-vite 的终端里看不到 ——
   * "面试官不出声"时只能靠这条通道把关键节点传出来，否则只能猜。
   */
  ttsDebug(message: string): void {
    ipcRenderer.send('voice:ttsDebug', message)
  },

  /** 音频块流。seq 是"代"，抢话后的旧代块在播放器侧直接丢弃 */
  onTtsAudio(
    cb: (e: { seq: number; turnId: string; pcmBase64: string; sampleRate: number }) => void
  ): () => void {
    const h = (
      _e: unknown,
      payload: {
        seq: number
        turnId: string
        pcmBase64: string
        sampleRate: number
      }
    ): void => cb(payload)
    ipcRenderer.on('voice:ttsAudio', h)
    return () => ipcRenderer.off('voice:ttsAudio', h)
  },

  onTtsSynthDone(cb: (e: { turnId: string; seq: number }) => void): () => void {
    const h = (_e: unknown, payload: { turnId: string; seq: number }): void => cb(payload)
    ipcRenderer.on('voice:ttsSynthDone', h)
    return () => ipcRenderer.off('voice:ttsSynthDone', h)
  },

  onTtsPhase(cb: (e: { phase: string; message?: string }) => void): () => void {
    const h = (_e: unknown, payload: { phase: string; message?: string }): void => cb(payload)
    ipcRenderer.on('voice:ttsPhase', h)
    return () => ipcRenderer.off('voice:ttsPhase', h)
  },

  onTtsError(cb: (e: { message: string }) => void): () => void {
    const h = (_e: unknown, payload: { message: string }): void => cb(payload)
    ipcRenderer.on('voice:ttsError', h)
    return () => ipcRenderer.off('voice:ttsError', h)
  },

  /** 测试连接并拉模型列表。可传未保存的 baseUrl/apiKey。 */
  settingsTestKey(override?: {
    baseUrl?: string
    apiKey?: string
  }): Promise<Result<{ models: string[] }>> {
    return ipcRenderer.invoke('settings:testKey', override)
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
