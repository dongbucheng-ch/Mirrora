import { ElectronAPI } from '@electron-toolkit/preload'
import type { Result } from '../shared/ipc'
import type { DimensionScore, DocKind, RetrievedChunk } from '../shared/engine'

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

export interface RendererApi {
  /* 窗口 */
  setFillScreen(on: boolean): Promise<{ ok: boolean; on: boolean }>
  getFillScreen(): Promise<{ on: boolean }>
  onFillScreenChange(cb: (on: boolean) => void): () => void

  /* engine */
  enginePing(): Promise<Result<{ pong: true }>>
  engineMigrate(dbPath: string): Promise<Result<{ userVersion: number; tables: string[] }>>
  engineIsAvailable(): Promise<boolean>

  /* dialog */
  pickFiles(): Promise<Result<{ paths: string[] }>>

  /** 开发期调试：把渲染层的 console.log 转到主进程终端 */
  __engineLog(line: string): void

  /* profile —— 契约见 docs/03 §2：均返回裸数组/裸对象 */
  profileList(): Promise<Result<ProfileSummary[]>>
  profileCreate(input: { name: string; targetRole?: string }): Promise<Result<ProfileSummary>>
  profileUpdate(input: {
    id: string
    name?: string
    targetRole?: string
  }): Promise<Result<ProfileSummary>>
  profileDelete(profileId: string): Promise<Result<{ deleted: true }>>

  /* doc —— docList 返回裸数组 */
  docList(profileId: string): Promise<Result<DocumentMeta[]>>
  docIngest(input: {
    profileId: string
    kind: DocKind
    paths: string[]
  }): Promise<Result<{ jobIds: string[] }>>
  docDelete(documentId: string): Promise<Result<{ deleted: true }>>
  docPreview(documentId: string): Promise<Result<{ chars: string[]; chunkCount: number }>>
  onDocProgress(cb: (e: DocProgressEvent) => void): () => void

  /* retrieval */
  retrievalSearch(input: {
    profileId: string
    query: string
    kinds?: DocKind[]
    topK?: number
  }): Promise<Result<{ chunks: RetrievedChunk[] }>>

  /* scoring */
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
  >

  /* session */
  sessionStart(input: {
    profileId: string
    preset: 'quick' | 'standard'
    followupLevel: 'gentle' | 'standard' | 'pressure'
    withVoice: boolean
  }): Promise<Result<{ sessionId: string }>>
  sessionAnswer(input: {
    sessionId: string
    text: string
    source: 'voice' | 'text'
  }): Promise<Result<{ accepted: true }>>
  sessionSkip(input: { sessionId: string }): Promise<Result<{ accepted: true }>>
  sessionEnd(input: {
    sessionId: string
    reason: 'user' | 'completed'
  }): Promise<Result<{ reportId: string }>>
  sessionPttDown(input: {
    sessionId: string
  }): Promise<Result<{ accepted: true; state: string | null }>>
  onSessionEvent(cb: (e: SessionEventPayload) => void): () => void

  /* voice */
  asrStart(locale?: string): Promise<Result<{ format: string }>>
  asrWarmup(): Promise<Result<{ ready: boolean }>>
  asrIsReady(): Promise<{ ready: boolean }>
  asrChunk(input: { pcmBase64: string; sampleRate?: number }): Promise<Result<{ accepted: true }>>
  asrStop(): Promise<Result<{ text: string; receivedBytes: number; isFinal: true }>>
  onAsrPhase(cb: (e: { phase: string; message?: string }) => void): () => void
  onAsrTranscript(cb: (e: { text: string; isFinal: boolean }) => void): () => void
  onAsrError(cb: (e: { message: string }) => void): () => void

  /* tts（面试官播报） */
  ttsWarmup(): Promise<Result<{ ready: boolean; engine: 'sovits' | 'cosyvoice2' | 'say' | null }>>
  ttsStatus(): Promise<
    Result<{ ready: boolean; engine: 'sovits' | 'cosyvoice2' | 'say' | null; error: string | null }>
  >
  ttsSpeak(input: {
    turnId: string
    text: string
  }): Promise<Result<{ spoken: boolean; seq: number; estimatedMs: number }>>
  ttsInterrupt(): Promise<Result<{ interrupted: true }>>
  /** 播放队列放空后回执，主进程据此推进状态机（asking → listening） */
  ttsPlaybackDone(input: { turnId: string }): void
  /** 渲染层诊断（打到主进程终端），用于定位"面试官不出声" */
  ttsDebug(message: string): void
  onTtsAudio(
    cb: (e: { seq: number; turnId: string; pcmBase64: string; sampleRate: number }) => void
  ): () => void
  onTtsSynthDone(cb: (e: { turnId: string; seq: number }) => void): () => void
  onTtsPhase(cb: (e: { phase: string; message?: string }) => void): () => void
  onTtsError(cb: (e: { message: string }) => void): () => void

  /* settings (LLM) */
  settingsGetLlm(): Promise<Result<PublicLlmConfig>>
  settingsSetLlm(patch: Partial<LlmConfigInput>): Promise<Result<PublicLlmConfig>>
  settingsClearKey(): Promise<Result<{ cleared: true }>>
  settingsTestKey(override?: {
    baseUrl?: string
    apiKey?: string
  }): Promise<Result<{ models: string[] }>>
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: RendererApi
  }
}
