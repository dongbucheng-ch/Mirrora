import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type { Result, SessionEventPayload } from '../shared/ipc'
import type { EffectiveConfig } from '../shared/interview-config'
export type { SessionEventPayload } from '../shared/ipc'
import type {
  DimensionScore,
  DocIngestItem,
  DocKind,
  DocProgressEvent,
  DocumentMeta,
  ProfileSummary,
  ReportRecord,
  RetrievedChunk,
  SessionRecord,
  SessionScoreRecord,
  SessionTurnRecord,
  Scenario,
  ScenarioUsageEntry,
  Workspace
} from '../shared/engine'

export interface PublicLlmConfig {
  baseUrl: string
  modelChat: string
  modelScore: string
  thinkingChat: 'disabled' | 'low' | 'high' | 'max'
  thinkingScore: 'disabled' | 'low' | 'high' | 'max'
  hasApiKey: boolean
}

export interface ResumeTemplateInput {
  name?: string
  experience?: string
  education?: string
  projects?: string
  skills?: string
}

export type WorkspaceTemplateResult =
  | { workspace: Workspace; document: { ok: true; skipped: true } }
  | {
      workspace: Workspace
      document: { ok: true; skipped: false; documentId: string; chunkCount: number }
    }
  | { workspace: Workspace; document: { ok: false; message: string } }

export interface LlmConfigInput {
  baseUrl: string
  apiKey: string
  modelChat: string
  modelScore: string
  thinkingChat: 'disabled' | 'low' | 'high' | 'max'
  thinkingScore: 'disabled' | 'low' | 'high' | 'max'
}

export const api = {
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

  pickDirectory(): Promise<Result<{ paths: string[] }>> {
    return ipcRenderer.invoke('dialog:pickDirectory')
  },

  __engineLog(line: string): void {
    ipcRenderer.send('debug:rendererLog', line)
  },

  reportGet(
    sessionId: string
  ): Promise<Result<{ status: string; error: string | null; report: ReportRecord | null }>> {
    return ipcRenderer.invoke('report:get', sessionId)
  },

  workspaceList(): Promise<Result<Workspace[]>> {
    return ipcRenderer.invoke('workspace:list')
  },

  workspaceSave(input: {
    id?: string
    name: string
    scenarioId?: string | null
  }): Promise<Result<Workspace>> {
    return ipcRenderer.invoke('workspace:save', input)
  },

  workspaceCreateFromTemplate(input: {
    workspaceId?: string
    name: string
    template: ResumeTemplateInput
  }): Promise<Result<WorkspaceTemplateResult>> {
    return ipcRenderer.invoke('workspace:createFromTemplate', input)
  },

  workspaceDelete(input: {
    workspaceId: string
    force?: boolean
  }): Promise<Result<{ deleted: true }>> {
    return ipcRenderer.invoke('workspace:delete', input)
  },

  scenarioUsage(scenarioId: string): Promise<Result<ScenarioUsageEntry[]>> {
    return ipcRenderer.invoke('scenario:usage', scenarioId)
  },

  scenarioList(): Promise<Result<Scenario[]>> {
    return ipcRenderer.invoke('scenario:list')
  },

  scenarioSave(input: {
    id?: string
    name: string
    version: string
    category?: string | null
    role?: string | null
    seniority?: string | null
    config: Record<string, unknown>
  }): Promise<Result<Scenario>> {
    return ipcRenderer.invoke('scenario:save', input)
  },

  scenarioGet(scenarioId: string): Promise<Result<Scenario>> {
    return ipcRenderer.invoke('scenario:get', scenarioId)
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

  docList(workspaceId: string): Promise<Result<DocumentMeta[]>> {
    return ipcRenderer.invoke('doc:list', workspaceId)
  },

  docIngest(input: {
    workspaceId: string
    kind: DocKind
    paths: string[]
  }): Promise<Result<{ items: DocIngestItem[] }>> {
    return ipcRenderer.invoke('doc:ingest', input)
  },

  docIngestFolder(input: { workspaceId: string; kind: DocKind; path: string }): Promise<
    Result<{
      imported: {
        path: string
        documentId: string
        chunkCount: number
        charCount: number
        qaCount: number
      }[]
      failed: { path: string; reason: string }[]
    }>
  > {
    return ipcRenderer.invoke('doc:ingestFolder', input)
  },

  reportGeneratePartial(
    sessionId: string
  ): Promise<Result<{ status: string; error: string | null }>> {
    return ipcRenderer.invoke('report:generatePartial', sessionId)
  },

  reportRetry(sessionId: string): Promise<Result<{ status: string; error: string | null }>> {
    return ipcRenderer.invoke('report:retry', sessionId)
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
    workspaceId: string
    scenarioId: string | null
    scoringEnabled: boolean
    preset: 'quick' | 'standard'
    followupLevel: 'gentle' | 'standard' | 'pressure'
    withVoice: boolean
  }): Promise<Result<{ sessionId: string; effectiveConfig: EffectiveConfig }>> {
    return ipcRenderer.invoke('session:start', input)
  },

  sessionAnswer(input: {
    sessionId: string
    text: string
    source: 'voice' | 'text'
  }): Promise<Result<{ accepted: true }>> {
    return ipcRenderer.invoke('session:answer', input)
  },

  sessionList(input?: {
    limit?: number
    offset?: number
    workspaceId?: string
  }): Promise<Result<SessionRecord[]>> {
    return ipcRenderer.invoke('session:list', input)
  },

  sessionGet(sessionId: string): Promise<
    Result<{
      session: SessionRecord
      turns: SessionTurnRecord[]
      scores: SessionScoreRecord[]
    }>
  > {
    return ipcRenderer.invoke('session:get', sessionId)
  },

  sessionClose(input: { sessionId: string }): Promise<Result<{ closed: true }>> {
    return ipcRenderer.invoke('session:close', input)
  },

  sessionPttDown(input: {
    sessionId: string
  }): Promise<Result<{ accepted: true; state: string | null }>> {
    return ipcRenderer.invoke('session:pttDown', input)
  },

  sessionEnd(input: {
    sessionId: string
    reason: 'user' | 'completed'
  }): Promise<Result<{ reportId: string; reportStatus: string; reportError: string | null }>> {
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

  settingsGetInterview(): Promise<Result<{ scoringEnabled: boolean; followupEnabled: boolean }>> {
    return ipcRenderer.invoke('settings:getInterview')
  },

  settingsSetInterview(patch: {
    scoringEnabled?: boolean
    followupEnabled?: boolean
  }): Promise<Result<{ scoringEnabled: boolean; followupEnabled: boolean }>> {
    return ipcRenderer.invoke('settings:setInterview', patch)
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
