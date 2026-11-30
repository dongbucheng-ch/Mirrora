<script setup lang="ts">
/** AI 模型设置 */
import { computed, onMounted, ref } from 'vue'
import { settings } from '../../stores/settings'
import { type ThinkingLevel } from '../../types'
import SettingGroup from '../../components/ui/SettingGroup.vue'
import SettingRow from '../../components/ui/SettingRow.vue'
import Select from '../../components/ui/Select.vue'
import Slider from '../../components/ui/Slider.vue'

const PROVIDERS = [
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'ollama', label: 'Ollama（本地）' },
  { value: 'custom', label: '自定义' }
]

const PRESET_URL: Record<string, string> = {
  deepseek: 'https://api.deepseek.com',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  ollama: 'http://127.0.0.1:11434/v1',
  custom: ''
}

const THINKING: { value: ThinkingLevel; label: string }[] = [
  { value: 'disabled', label: '关闭' },
  { value: 'low', label: '低' },
  { value: 'high', label: '高' },
  { value: 'max', label: '最高' }
]

const CHAT_MODELS = computed(() => {
  switch (settings.model.provider) {
    case 'deepseek':
      return [
        { value: 'deepseek-flash', label: 'deepseek-flash（快、便宜）' },
        { value: 'deepseek-v4-pro', label: 'deepseek-v4-pro（强、贵）' }
      ]
    case 'openai':
      return [
        { value: 'gpt-4o-mini', label: 'gpt-4o-mini' },
        { value: 'gpt-4o', label: 'gpt-4o' }
      ]
    case 'anthropic':
      return [
        { value: 'claude-sonnet-4', label: 'claude-sonnet-4' },
        { value: 'claude-opus-4', label: 'claude-opus-4' }
      ]
    case 'ollama':
      return [
        { value: 'qwen2.5:7b', label: 'qwen2.5:7b' },
        { value: 'llama3.1:8b', label: 'llama3.1:8b' }
      ]
    default:
      return [
        { value: settings.model.modelChat, label: settings.model.modelChat || '自定义模型名' }
      ]
  }
})

function onProvider(v: string): void {
  settings.model.provider = v as typeof settings.model.provider
  const url = PRESET_URL[v]
  if (url) settings.model.baseUrl = url
  settings.model.modelChat = CHAT_MODELS.value[0].value
  settings.model.modelScore = CHAT_MODELS.value[CHAT_MODELS.value.length - 1].value
}

/* ---------------- 与主进程同步 ---------------- */

/**
 * 引擎侧（main）的真实配置状态。
 *
 * 为什么不能只用 settings.model.apiKey：
 *   API Key 存在 main（safeStorage 加密），渲染层拿不到明文。
 *   这里只保存 hasApiKey，用来显示"已配置/未配置"。
 */
const llmState = ref<{
  loaded: boolean
  hasApiKey: boolean
  saving: boolean
  testing: boolean
  lastTest: { ok: boolean; message: string; at: number } | null
}>({ loaded: false, hasApiKey: false, saving: false, testing: false, lastTest: null })

/** 用户在输入框里新填的 key。只在本次会话内存里，保存后清空。 */
const newApiKey = ref('')

/** 从 main 拉当前配置（不含 key） */
async function loadLlm(): Promise<void> {
  const res = await window.api.settingsGetLlm()
  if (!res.ok) {
    llmState.value.lastTest = { ok: false, message: res.message, at: Date.now() }
    return
  }
  llmState.value.loaded = true
  llmState.value.hasApiKey = res.data.hasApiKey

  // 把非敏感项同步到界面
  settings.model.baseUrl = res.data.baseUrl
  settings.model.modelChat = res.data.modelChat
  settings.model.modelScore = res.data.modelScore
  settings.model.thinkingChat = res.data.thinkingChat
  settings.model.thinkingScore = res.data.thinkingScore
}

/**
 * 保存到 main。
 *
 * apiKey 只在用户填了新值时才传 —— 传空字符串表示"不改"，
 * 否则每次保存都会把已加密的 key 覆盖成空。
 */
async function persistLlm(): Promise<void> {
  llmState.value.saving = true
  try {
    const patch: Record<string, string> = {
      baseUrl: settings.model.baseUrl,
      modelChat: settings.model.modelChat,
      modelScore: settings.model.modelScore,
      thinkingChat: settings.model.thinkingChat,
      thinkingScore: settings.model.thinkingScore
    }
    if (newApiKey.value.trim()) patch.apiKey = newApiKey.value.trim()

    const res = await window.api.settingsSetLlm(patch)
    if (res.ok) {
      llmState.value.hasApiKey = res.data.hasApiKey
      newApiKey.value = ''
      llmState.value.lastTest = {
        ok: true,
        message: '已保存',
        at: Date.now()
      }
    } else {
      llmState.value.lastTest = { ok: false, message: res.message, at: Date.now() }
    }
  } finally {
    llmState.value.saving = false
  }
}

/**
 * 测试连接（真实打 /models）。
 *
 * 与之前"演示版"的区别：这里真的发请求。
 * 所以有 loading 态，且失败时给出具体原因（Key 无效 / 网络不通）。
 */
async function testConnection(): Promise<void> {
  llmState.value.testing = true
  llmState.value.lastTest = null
  try {
    const res = await window.api.settingsTestKey({
      baseUrl: settings.model.baseUrl,
      // 优先测用户刚填的 key，其次用已保存的
      apiKey: newApiKey.value.trim() || undefined
    })

    if (res.ok) {
      llmState.value.lastTest = {
        ok: true,
        message: `连接成功，可用模型 ${res.data.models.length} 个`,
        at: Date.now()
      }
      // 用真实模型列表更新下拉框
      if (res.data.models.length > 0) {
        discoveredModels.value = res.data.models
      }
    } else {
      llmState.value.lastTest = { ok: false, message: res.message, at: Date.now() }
    }
  } finally {
    llmState.value.testing = false
  }
}

/** 从 /models 拉到的真实模型列表。空表示还没测过。 */
const discoveredModels = ref<string[]>([])

/** 优先用真实列表，其次用内置预设 */
const chatModelOptions = computed(() => {
  if (discoveredModels.value.length > 0) {
    return discoveredModels.value.map((m) => ({ value: m, label: m }))
  }
  return CHAT_MODELS.value
})

async function clearKey(): Promise<void> {
  const res = await window.api.settingsClearKey()
  if (res.ok) {
    llmState.value.hasApiKey = false
    newApiKey.value = ''
    llmState.value.lastTest = { ok: true, message: '已删除 Key', at: Date.now() }
  }
}

onMounted(() => void loadLlm())
</script>

<template>
  <div class="page">
    <SettingGroup title="服务商">
      <SettingRow title="服务商" desc="决定默认 Base URL 与可选模型列表">
        <Select
          :model-value="settings.model.provider"
          :options="PROVIDERS"
          @update:model-value="onProvider"
        />
      </SettingRow>

      <SettingRow title="Base URL" desc="兼容 OpenAI 协议的服务地址">
        <input v-model="settings.model.baseUrl" class="input" spellcheck="false" />
      </SettingRow>

      <SettingRow
        title="API Key"
        :desc="
          llmState.hasApiKey
            ? '已配置（加密保存在本机 Keychain），留空表示不修改'
            : '还没有配置，填写后才能开始面试'
        "
      >
        <input
          v-model="newApiKey"
          class="input input--secret"
          type="password"
          :placeholder="llmState.hasApiKey ? '••••••••（已保存）' : 'sk-...'"
          spellcheck="false"
          autocomplete="off"
        />
        <button class="btn tap" :disabled="llmState.saving" @click="persistLlm">
          {{ llmState.saving ? '保存中…' : '保存' }}
        </button>
        <button v-if="llmState.hasApiKey" class="btn tap" @click="clearKey">删除</button>
      </SettingRow>

      <SettingRow
        title="连接测试"
        :desc="llmState.lastTest?.message ?? '验证 Key 是否可用，并拉取真实模型列表'"
      >
        <button class="btn tap" :disabled="llmState.testing" @click="testConnection">
          {{ llmState.testing ? '测试中…' : '测试连接' }}
        </button>
        <span
          v-if="llmState.lastTest"
          class="dot"
          :class="llmState.lastTest.ok ? 'dot--ok' : 'dot--bad'"
        />
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="模型分配" desc="对话与评分用不同模型是刻意的：一个要快，一个要较真">
      <SettingRow title="对话模型" desc="出题、追问。建议选响应快的">
        <Select v-model="settings.model.modelChat" :options="chatModelOptions" />
      </SettingRow>

      <SettingRow title="评分模型" desc="复盘评分。建议选能力最强的">
        <Select v-model="settings.model.modelScore" :options="chatModelOptions" />
      </SettingRow>

      <SettingRow title="对话思考强度" desc="关闭可获得最低延迟；开启会让面试官停顿数秒">
        <Select v-model="settings.model.thinkingChat" :options="THINKING" />
      </SettingRow>

      <SettingRow title="评分思考强度" desc="评分只跑一次，开高一点更划算">
        <Select v-model="settings.model.thinkingScore" :options="THINKING" />
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="生成参数">
      <SettingRow title="Temperature" desc="越高越随机。面试场景建议 0.6–0.8" block>
        <Slider v-model="settings.model.temperature" :min="0" :max="2" :step="0.05" />
      </SettingRow>
      <SettingRow title="单次最大输出 Token" desc="过小会导致回答被截断" block>
        <Slider v-model="settings.model.maxTokens" :min="256" :max="8192" :step="128" />
      </SettingRow>
    </SettingGroup>
  </div>
</template>

<style scoped>
.page {
  padding: 4px 0 32px;
}
</style>
