import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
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

const api = {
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

  enginePing(): Promise<Result<{ pong: true }>> {
    return ipcRenderer.invoke('engine:ping')
  },

  engineMigrate(dbPath: string): Promise<Result<{ userVersion: number; tables: string[] }>> {
    return ipcRenderer.invoke('engine:migrate', dbPath)
  },

  engineIsAvailable(): Promise<boolean> {
    return ipcRenderer.invoke('engine:isAvailable')
  },

  pickFiles(): Promise<Result<{ paths: string[] }>> {
    return ipcRenderer.invoke('dialog:pickFiles')
  },

  __engineLog(line: string): void {
    ipcRenderer.send('debug:rendererLog', line)
  },

  profileList(): Promise<Result<ProfileSummary[]>> {
    return ipcRenderer.invoke('profile:list')
  },

  profileCreate(input: { name: string; targetRole?: string }): Promise<Result<ProfileSummary>> {
    return ipcRenderer.invoke('profile:create', input)
  },

  profileUpdate(input: {
    id: string
    name?: string
    targetRole?: string
  }): Promise<Result<ProfileSummary>> {
    return ipcRenderer.invoke('profile:update', input)
  },

  profileDelete(profileId: string): Promise<Result<{ deleted: true }>> {
    return ipcRenderer.invoke('profile:delete', profileId)
  },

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

  onDocProgress(cb: (e: DocProgressEvent) => void): () => void {
    const h = (_e: unknown, payload: DocProgressEvent): void => cb(payload)
    ipcRenderer.on('doc:progress', h)
    return () => ipcRenderer.off('doc:progress', h)
  },

  retrievalSearch(input: {
    profileId: string
    query: string
    kinds?: DocKind[]
    topK?: number
  }): Promise<Result<{ chunks: RetrievedChunk[] }>> {
    return ipcRenderer.invoke('retrieval:search', input)
  },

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

  onSessionEvent(cb: (e: SessionEventPayload) => void): () => void {
    const h = (_e: unknown, payload: SessionEventPayload): void => cb(payload)
    ipcRenderer.on('session:event', h)
    return () => ipcRenderer.off('session:event', h)
  },

  settingsGetLlm(): Promise<Result<PublicLlmConfig>> {
    return ipcRenderer.invoke('settings:getLlm')
  },

  settingsSetLlm(patch: Partial<LlmConfigInput>): Promise<Result<PublicLlmConfig>> {
    return ipcRenderer.invoke('settings:setLlm', patch)
  },

  settingsClearKey(): Promise<Result<{ cleared: true }>> {
    return ipcRenderer.invoke('settings:clearKey')
  },

  asrStart(locale?: string): Promise<Result<{ format: string }>> {
    return ipcRenderer.invoke('voice:asrStart', locale)
  },

  asrWarmup(): Promise<Result<{ ready: boolean }>> {
    return ipcRenderer.invoke('voice:asrWarmup')
  },

  asrIsReady(): Promise<{ ready: boolean }> {
    return ipcRenderer.invoke('voice:asrIsReady')
  },

  asrChunk(input: { pcmBase64: string; sampleRate?: number }): void {
    ipcRenderer.send('voice:asrChunk', input)
  },

  asrStop(): Promise<Result<{ text: string; receivedBytes: number; isFinal: true }>> {
    return ipcRenderer.invoke('voice:asrStop')
  },

  onAsrPhase(cb: (e: { phase: string; message?: string }) => void): () => void {
    const h = (_e: unknown, payload: { phase: string; message?: string }): void => cb(payload)
    ipcRenderer.on('voice:asrPhase', h)
    return () => ipcRenderer.off('voice:asrPhase', h)
  },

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

  ttsWarmup(): Promise<Result<{ ready: boolean; engine: 'sovits' | 'cosyvoice2' | 'say' | null }>> {
    return ipcRenderer.invoke('voice:ttsWarmup')
  },

  ttsStatus(): Promise<
    Result<{ ready: boolean; engine: 'sovits' | 'cosyvoice2' | 'say' | null; error: string | null }>
  > {
    return ipcRenderer.invoke('voice:ttsStatus')
  },

  ttsSpeak(input: {
    turnId: string
    text: string
  }): Promise<Result<{ spoken: boolean; seq: number; estimatedMs: number }>> {
    return ipcRenderer.invoke('voice:ttsSpeak', input)
  },

  ttsInterrupt(): Promise<Result<{ interrupted: true }>> {
    return ipcRenderer.invoke('voice:ttsInterrupt')
  },

  ttsPlaybackDone(input: { turnId: string }): void {
    ipcRenderer.send('voice:ttsPlaybackDone', input)
  },

  ttsDebug(message: string): void {
    ipcRenderer.send('voice:ttsDebug', message)
  },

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
