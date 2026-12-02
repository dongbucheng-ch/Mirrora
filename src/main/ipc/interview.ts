import { ipcMain, webContents } from 'electron'
import type { FollowupLevel, Preset } from '../interview/types'
import type { DocumentMeta, Workspace } from '../../shared/engine'
import { resolveEffectiveConfig, type ScenarioSnapshot } from '../../shared/interview-config'
import { activeSessionId, abandonSettledSessions } from '../interview/runner'
import { checkDocumentsReady, checkNoActiveSession } from '../interview/start-preflight'
import { generateReport } from '../report/runner'
import { getLlmConfig } from '../llm/config-store'
import { search } from '../retrieval'
import * as engine from '../engine/client'
import { dbPath } from '../engine/paths'
import { toResult } from './result'
import {
  configurePersistence,
  dispatch,
  endSession,
  flushPersistence,
  getSnapshot,
  startSession,
  type RunnerDeps,
  type SessionEventOut
} from '../interview/runner'

function fail(code: string, message: string): Error {
  return Object.assign(new Error(message), { code })
}

interface PreflightInput {
  workspaceId: string
  scenarioId: string | null
}

async function loadWorkspace(workspaceId: string): Promise<Workspace> {
  const res = await engine.call('workspace.list', { dbPath: dbPath() })
  const found = res.workspaces.find((w) => w.id === workspaceId)
  if (!found) throw fail('NOT_FOUND', '面试空间不存在')
  return found
}

async function loadScenarioSnapshot(args: PreflightInput): Promise<ScenarioSnapshot | null> {
  if (!args.scenarioId) return null
  try {
    const res = await engine.call('scenario.get', {
      dbPath: dbPath(),
      scenarioId: args.scenarioId
    })
    return {
      id: res.scenario.id,
      name: res.scenario.name,
      version: res.scenario.version,
      config: res.scenario.config,
      capturedAt: new Date().toISOString()
    }
  } catch {
    throw fail('NOT_FOUND', '绑定的场景已不存在，请重新选择场景')
  }
}

async function loadDocuments(workspaceId: string): Promise<DocumentMeta[]> {
  const res = await engine.call('doc.list', { dbPath: dbPath(), workspaceId })
  return res.documents
}

function assertStartable(documents: DocumentMeta[]): void {
  const blocker = checkDocumentsReady(documents)
  if (blocker) throw fail(blocker.code, blocker.message)
}

function assertNoActiveSession(): void {
  const blocker = checkNoActiveSession(activeSessionId())
  if (blocker) throw fail(blocker.code, blocker.message)
}

function broadcast(event: SessionEventOut): void {
  for (const wc of webContents.getAllWebContents()) {
    if (!wc.isDestroyed()) wc.send('session:event', event)
  }
}

function buildDeps(): RunnerDeps {
  const cfg = getLlmConfig()

  return {
    retrieve: async ({ profileId, query, kinds, topK }) => {
      const chunks = await search({ workspaceId: profileId, query, kinds, topK })
      return chunks.map((c) => ({ id: c.chunkId, kind: c.kind, text: c.text }))
    },

    validateEvidence: async ({ answer, dimensions, baseChunks, qaAnswer }) => {
      const __t = Date.now()
      const res = await engine.call('evidence.validate', {
        answer,
        dimensions,
        baseChunks,
        qaAnswer: qaAnswer ?? null
      })
      console.log('[T]   证据校验 ' + (Date.now() - __t) + 'ms')
      return {
        dimensions: res.dimensions,
        dropped: res.dropped,
        turnFailed: res.turnFailed
      }
    },

    emit: broadcast,

    llmConfig: () => ({
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey,
      model: cfg.modelChat,
      thinking: cfg.thinkingChat,
      jsonMode: true
    }),

    scoreConfig: () => ({
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey,
      model: cfg.modelScore,
      thinking: cfg.thinkingScore,
      jsonMode: true
    }),

    matchQa: undefined
  }
}

let persistenceConfigured = false

function ensurePersistence(): void {
  if (persistenceConfigured) return
  persistenceConfigured = true
  configurePersistence({
    saveSession: async (payload) => {
      await engine.call('session.save', { dbPath: dbPath(), session: payload })
    }
  })
}

export function registerInterviewIpc(): void {
  ensurePersistence()

  ipcMain.handle(
    'session:start',
    (
      _e,
      input: {
        workspaceId: string
        scenarioId: string | null
        scoringEnabled: boolean
        preset: Preset
        followupLevel: FollowupLevel
        withVoice: boolean
      }
    ) =>
      toResult(async () => {
        const cfg = getLlmConfig()
        if (!cfg.apiKey) throw fail('NO_API_KEY', '还没有配置 DeepSeek API Key，请先到设置页填写')

        abandonSettledSessions()
        assertNoActiveSession()
        const workspace = await loadWorkspace(input.workspaceId)
        const scenario = await loadScenarioSnapshot(input)
        const documents = await loadDocuments(input.workspaceId)
        assertStartable(documents)

        const effectiveConfig = resolveEffectiveConfig({
          scenario,
          preset: input.preset,
          followup: input.followupLevel,
          scoringEnabled: input.scoringEnabled
        })

        const sessionId = startSession({
          deps: buildDeps(),
          workspaceId: workspace.id,
          scenarioId: scenario?.id ?? null,
          scenarioSnapshot: scenario,
          effectiveConfig,
          preset: input.preset,
          followupLevel: input.followupLevel,
          withVoice: input.withVoice
        })

        await flushPersistence()
        return { sessionId, effectiveConfig }
      })
  )

  ipcMain.handle(
    'session:answer',
    (_e, input: { sessionId: string; text: string; source: 'voice' | 'text' }) =>
      toResult(async () => {
        const snap = getSnapshot(input.sessionId)
        if (!snap) throw new Error('会话不存在')

        const turnId = snap.currentTurnId
        if (!turnId) throw new Error('当前没有正在进行的题目')

        let answerText = input.text
        let displayText = input.text
        if (input.source === 'voice') {
          try {
            const fixed = await engine.call('text.postprocess', {
              dbPath: dbPath(),
              profileId: snap.profileId,
              text: input.text
            })
            answerText = fixed.raw
            displayText = fixed.text
            if (fixed.corrections.length > 0) {
              console.log(
                '[text] 纠错 ' + fixed.corrections.length + ' 处:',
                fixed.corrections.map(([a, b]) => a + '→' + b).join(', ')
              )
            }
          } catch (err) {
            console.warn('[text] 后处理失败，使用原文:', (err as Error).message)
          }
        }

        if (input.source === 'voice') {
          if (snap.state === 'listening') {
            dispatch(input.sessionId, { type: 'PTT_UP', turnId })
          }
          dispatch(input.sessionId, {
            type: 'ASR_FINAL',
            turnId,
            text: answerText,
            displayText
          })
        } else {
          dispatch(input.sessionId, { type: 'TYPE_ANSWER', turnId, text: answerText, displayText })
        }

        return { accepted: true as const }
      })
  )

  ipcMain.handle('session:pttDown', (_e, input: { sessionId: string }) =>
    toResult(async () => {
      const snap = getSnapshot(input.sessionId)
      if (!snap) throw new Error('会话不存在')

      const turnId = snap.currentTurnId
      if (!turnId) throw new Error('当前没有正在进行的题目')

      dispatch(input.sessionId, { type: 'PTT_DOWN', turnId })
      return { accepted: true as const, state: getSnapshot(input.sessionId)?.state ?? null }
    })
  )

  ipcMain.handle('session:close', (_e, input: { sessionId: string }) =>
    toResult(async () => {
      dispatch(input.sessionId, { type: 'CLOSE' })
      endSession(input.sessionId)
      await flushPersistence()
      return { closed: true as const }
    })
  )

  ipcMain.handle('session:end', (_e, input: { sessionId: string; reason: 'user' | 'completed' }) =>
    toResult(async () => {
      dispatch(input.sessionId, { type: 'FINISH', reason: input.reason })
      await flushPersistence()
      const report = await generateReport(input.sessionId, {
        onEvent: (event) => broadcast(event as unknown as SessionEventOut)
      })
      endSession(input.sessionId)
      await flushPersistence()
      return {
        reportId: `report-${input.sessionId}`,
        reportStatus: report.status,
        reportError: report.error ?? null
      }
    })
  )

  ipcMain.handle(
    'session:list',
    (_e, input?: { limit?: number; offset?: number; workspaceId?: string }) =>
      toResult(async () => {
        const res = await engine.call('session.list', {
          dbPath: dbPath(),
          limit: input?.limit ?? 50,
          offset: input?.offset ?? 0,
          workspaceId: input?.workspaceId
        })
        return res.sessions
      })
  )

  ipcMain.handle('session:get', (_e, sessionId: string) =>
    toResult(async () => {
      const res = await engine.call('session.get', { dbPath: dbPath(), sessionId })
      return res
    })
  )

  ipcMain.handle('session:snapshot', (_e, sessionId: string) =>
    toResult(() => {
      const snap = getSnapshot(sessionId)
      if (!snap) throw new Error('会话不存在')
      return { snapshot: snap }
    })
  )
}
