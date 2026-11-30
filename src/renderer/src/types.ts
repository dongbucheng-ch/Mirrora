export type Role = 'interviewer' | 'candidate'

export type Phase = 'intro' | 'resume_deep' | 'jd_skill' | 'behavior' | 'closing'

export type InterviewerState = 'idle' | 'thinking' | 'speaking' | 'listening' | 'transcribing'

export interface Message {
  id: string
  role: Role
  text: string
  phase?: Phase
  confidence?: number
  streaming?: boolean
  turn?: number
  highlight?: string
}

export const PHASE_META: Record<Phase, { label: string; code: string }> = {
  intro: { label: '自我介绍', code: '01' },
  resume_deep: { label: '简历深挖', code: '02' },
  jd_skill: { label: '岗位能力', code: '03' },
  behavior: { label: '行为协作', code: '04' },
  closing: { label: '候选人反问', code: '05' }
}

export type SessionStatus = 'draft' | 'ready' | 'finished'

export interface SessionDocs {
  jd: number
  resume: number
  extra: number
}

export interface InterviewSession {
  id: string
  name: string
  role: string
  createdAt: number
  updatedAt: number
  preset: Preset
  status: SessionStatus
  docs: SessionDocs
  lastScore?: number
  runs: number
}

export interface PendingFile {
  id: string
  kind: UploadKind
  name: string
  size: number
  status: 'pending' | 'parsing' | 'indexing' | 'ready' | 'failed'
  progress: number
  error?: string
}

export type ThemeMode = 'dark' | 'light'

export type ProviderId = 'deepseek' | 'openai' | 'anthropic' | 'ollama' | 'custom'
export type ThinkingLevel = 'disabled' | 'low' | 'high' | 'max'
export type FollowupLevel = 'gentle' | 'standard' | 'pressure'
import type { DocKind, Preset } from '../../shared/engine'

export type { Preset } from '../../shared/engine'

export interface ModelSettings {
  provider: ProviderId
  baseUrl: string
  apiKey: string
  hasApiKey: boolean
  modelChat: string
  modelScore: string
  thinkingChat: ThinkingLevel
  thinkingScore: ThinkingLevel
  temperature: number
  maxTokens: number
  lastTest?: { ok: boolean; message: string; models?: string[]; at: number }
}

export interface ProxySettings {
  enabled: boolean
  protocol: 'http' | 'https' | 'socks5'
  host: string
  port: number
  username: string
  password: string
  bypass: string
  bypassLocal: boolean
}

export type { DocKind } from '../../shared/engine'

export type UploadKind = 'jd' | 'resume' | 'extra'

export interface KnowledgeBase {
  id: string
  name: string
  kind: DocKind
  docCount: number
  chunkCount: number
  updatedAt: number
  active: boolean
}

export interface GeneralSettings {
  opacity: number
  alwaysOnTop: boolean
  mouseThrough: boolean
  stealthMode: boolean
  hideDock: boolean
  hideTray: boolean
  launchAtLogin: boolean
  language: 'zh-CN' | 'en-US'
  theme: ThemeMode
  followupLevel: FollowupLevel
  preset: Preset
  ttsEnabled: boolean
  ttsVoice: string
  micDeviceId: string
}

export interface ShortcutItem {
  id: string
  label: string
  accelerator: string
  group: 'global' | 'interview'
}

export interface AppSettings {
  model: ModelSettings
  proxy: ProxySettings
  general: GeneralSettings
  shortcuts: ShortcutItem[]
}

export const DEFAULT_SETTINGS: AppSettings = {
  model: {
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    apiKey: '',
    hasApiKey: false,
    modelChat: 'deepseek-flash',
    modelScore: 'deepseek-v4-pro',
    thinkingChat: 'disabled',
    thinkingScore: 'high',
    temperature: 0.7,
    maxTokens: 2048
  },
  proxy: {
    enabled: false,
    protocol: 'http',
    host: '127.0.0.1',
    port: 7890,
    username: '',
    password: '',
    bypass: '',
    bypassLocal: true
  },
  general: {
    opacity: 1,
    alwaysOnTop: false,
    mouseThrough: false,
    stealthMode: false,
    hideDock: false,
    hideTray: false,
    launchAtLogin: false,
    language: 'zh-CN',
    theme: 'dark',
    followupLevel: 'standard',
    preset: 'quick',
    ttsEnabled: true,
    ttsVoice: 'Eddy',
    micDeviceId: 'default'
  },
  shortcuts: [
    { id: 'ptt', label: '按住说话', accelerator: 'Space', group: 'interview' },
    { id: 'skip', label: '跳过当前题', accelerator: 'CommandOrControl+Right', group: 'interview' },
    { id: 'finish', label: '结束面试', accelerator: 'CommandOrControl+Enter', group: 'interview' },
    {
      id: 'toggleWindow',
      label: '显示 / 隐藏窗口',
      accelerator: 'CommandOrControl+Shift+M',
      group: 'global'
    },
    { id: 'newSession', label: '开始新面试', accelerator: 'CommandOrControl+N', group: 'global' },
    { id: 'settings', label: '打开设置', accelerator: 'CommandOrControl+,', group: 'global' }
  ]
}
