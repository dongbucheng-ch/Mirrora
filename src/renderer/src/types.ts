export type Role = 'interviewer' | 'candidate'

export type Phase = 'intro' | 'resume_deep' | 'jd_skill' | 'behavior' | 'closing'

export type InterviewerState =
  | 'idle'
  | 'thinking'
  | 'speaking'
  | 'listening'
  | 'transcribing'

export interface Message {
  id: string
  role: Role
  text: string
  phase?: Phase
  /** 你的回答被识别置信度，低于 0.5 显示警示 */
  confidence?: number
  /** 面试官正在流式吐字 */
  streaming?: boolean
  /** 这一条属于第几题，用于题号角标 */
  turn?: number
  /** 需要在正文里高亮的片段（报告跳转回来时用） */
  highlight?: string
}

export const PHASE_META: Record<Phase, { label: string; code: string }> = {
  intro: { label: '自我介绍', code: '01' },
  resume_deep: { label: '简历深挖', code: '02' },
  jd_skill: { label: '岗位能力', code: '03' },
  behavior: { label: '行为协作', code: '04' },
  closing: { label: '候选人反问', code: '05' }
}

/* ==========================================================
   设置相关类型 —— 与 docs/03 的 SettingsPublic 对齐，
   额外补了本文件新增的窗口/快捷键分组。
   ========================================================== */

/* ==========================================================
   会话（一次面试的完整准备上下文）
   一个会话 = 名字 + 岗位 + JD/简历/补充资料 + 面试配置
   ========================================================== */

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
  /** 历史最高分 */
  lastScore?: number
  /** 已跑过的场次数 */
  runs: number
}

/** 引导流程中待上传的文件（前端本地模型，接后端后换成 DocumentMeta） */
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
export type Preset = 'quick' | 'standard'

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
  /** 连接测试结果 */
  lastTest?: { ok: boolean; message: string; models?: string[]; at: number }
}

export interface ProxySettings {
  enabled: boolean
  protocol: 'http' | 'https' | 'socks5'
  host: string
  port: number
  username: string
  password: string
  /** 不走代理的域名，逗号分隔 */
  bypass: string
  /** localhost 直连 */
  bypassLocal: boolean
}

/** 落库后的资料类型 */
export type DocKind = 'jd' | 'resume' | 'qa'

/**
 * 上传时用户看到的槽位。与 DocKind 不是一一对应：
 * 「其他资料」允许混放问答库和项目复盘，入库后再按内容归类。
 */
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
  /** 窗口透明度 0.6 - 1 */
  opacity: number
  alwaysOnTop: boolean
  /** 鼠标穿透：点击穿过窗口 */
  mouseThrough: boolean
  /** 隐身模式：截屏/录屏时隐藏内容 */
  stealthMode: boolean
  /** 隐藏 Dock 图标 */
  hideDock: boolean
  /** 隐藏菜单栏状态图标 */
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
  /** Electron accelerator 字符串 */
  accelerator: string
  /** 分组，用于界面分栏 */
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
    { id: 'toggleWindow', label: '显示 / 隐藏窗口', accelerator: 'CommandOrControl+Shift+M', group: 'global' },
    { id: 'newSession', label: '开始新面试', accelerator: 'CommandOrControl+N', group: 'global' },
    { id: 'settings', label: '打开设置', accelerator: 'CommandOrControl+,', group: 'global' }
  ]
}
