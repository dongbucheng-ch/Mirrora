<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { settings } from '../../stores/settings'
import SettingGroup from '../../components/ui/SettingGroup.vue'
import SettingRow from '../../components/ui/SettingRow.vue'
import Toggle from '../../components/ui/Toggle.vue'
import Slider from '../../components/ui/Slider.vue'
import Select from '../../components/ui/Select.vue'

const VOICES = [
  { value: 'Eddy', label: 'Eddy（中文·大陆）' },
  { value: 'Flo', label: 'Flo（中文·大陆）' },
  { value: 'Grandma', label: 'Grandma（中文·大陆）' },
  { value: 'Meijia', label: 'Meijia（中文·台湾）' }
]

const PRESETS = [
  { value: 'quick', label: '精简 · 8 题 · 约 10 分钟' },
  { value: 'standard', label: '标准 · 15 题 · 约 25 分钟' }
]

const micDevices = ref<{ value: string; label: string }[]>([
  { value: 'default', label: '系统默认' }
])
const micError = ref<string | null>(null)

async function loadMicDevices(): Promise<void> {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true })
    s.getTracks().forEach((t) => t.stop())

    const all = await navigator.mediaDevices.enumerateDevices()
    const inputs = all.filter((d) => d.kind === 'audioinput')

    micDevices.value = [
      { value: 'default', label: '系统默认' },
      ...inputs.map((d, i) => ({
        value: d.deviceId,
        label: d.label || `麦克风 ${i + 1}`
      }))
    ]
    micError.value = null
  } catch (err) {
    micError.value = `无法枚举麦克风：${(err as Error).message}`
  }
}

const FOLLOWUP = [
  { value: 'gentle', label: '温和 · 不追问' },
  { value: 'standard', label: '标准 · 每题最多追 1 层' },
  { value: 'pressure', label: '压力 · 最多追 3 层' }
]

onMounted(() => void loadMicDevices())

const interview = ref({ scoringEnabled: false, followupEnabled: false })
const interviewError = ref<string | null>(null)
const interviewSaved = ref(false)

async function loadInterview(): Promise<void> {
  const res = await window.api.settingsGetInterview()
  if (res.ok) interview.value = res.data
  else interviewError.value = res.message
}

async function saveInterview(patch: {
  scoringEnabled?: boolean
  followupEnabled?: boolean
}): Promise<void> {
  const res = await window.api.settingsSetInterview(patch)
  if (res.ok) {
    interview.value = res.data
    interviewError.value = null
    interviewSaved.value = true
    window.setTimeout(() => {
      interviewSaved.value = false
    }, 2000)
  } else {
    interviewError.value = res.message
    interviewSaved.value = false
  }
}

onMounted(() => void loadInterview())

const stealthHint = computed(() =>
  settings.general.stealthMode
    ? '截屏与录屏时窗口内容将被遮挡，适合边工作边练习'
    : '关闭后窗口内容可被截屏捕获'
)
</script>

<template>
  <div class="page">
    <SettingGroup title="窗口" desc="这几个开关依赖主进程 API，接后端后生效">
      <SettingRow title="窗口透明度" desc="调低后可叠在文档上对照，边看资料边练" block>
        <Slider
          v-model="settings.general.opacity"
          :min="0.4"
          :max="1"
          :step="0.02"
          :format="(v) => Math.round(v * 100) + '%'"
        />
      </SettingRow>

      <SettingRow title="窗口置顶" desc="始终显示在最前面">
        <Toggle v-model="settings.general.alwaysOnTop" />
      </SettingRow>

      <SettingRow title="鼠标穿透" desc="点击会穿过窗口。开启后需用快捷键关闭才能操作界面">
        <Toggle v-model="settings.general.mouseThrough" />
      </SettingRow>

      <SettingRow title="隐身模式" :desc="stealthHint">
        <Toggle v-model="settings.general.stealthMode" />
      </SettingRow>

      <SettingRow title="隐藏 Dock 图标" desc="只保留菜单栏图标，不占 Dock 位">
        <Toggle v-model="settings.general.hideDock" />
      </SettingRow>

      <SettingRow title="隐藏状态栏图标" desc="完全隐藏，只能通过全局快捷键唤起">
        <Toggle v-model="settings.general.hideTray" />
      </SettingRow>

      <SettingRow title="开机启动">
        <Toggle v-model="settings.general.launchAtLogin" />
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="面试">
      <SettingRow title="评分" desc="开启后每轮回答会被评分，并在结束后生成复盘报告">
        <Toggle
          :model-value="interview.scoringEnabled"
          @update:model-value="(v: boolean) => void saveInterview({ scoringEnabled: v })"
        />
      </SettingRow>

      <SettingRow title="追问" desc="关闭后每题只问一次，不再根据回答追问">
        <Toggle
          :model-value="interview.followupEnabled"
          @update:model-value="(v: boolean) => void saveInterview({ followupEnabled: v })"
        />
      </SettingRow>

      <SettingRow v-if="interviewError" title="设置读写失败" :desc="interviewError">
        <button type="button" class="inline-retry" @click="() => void loadInterview()">重试</button>
      </SettingRow>

      <SettingRow v-else-if="interviewSaved" title="已保存" desc="设置会立即生效">
        <span />
      </SettingRow>

      <SettingRow title="面试长度">
        <Select v-model="settings.general.preset" :options="PRESETS" />
      </SettingRow>

      <SettingRow title="追问强度" desc="压力档会连追三层，第一次用建议先选标准">
        <Select v-model="settings.general.followupLevel" :options="FOLLOWUP" />
      </SettingRow>

      <SettingRow title="语音朗读题目" desc="关闭后只有文字，麦克风立即解锁">
        <Toggle v-model="settings.general.ttsEnabled" />
      </SettingRow>

      <SettingRow title="朗读音色">
        <Select
          v-model="settings.general.ttsVoice"
          :options="VOICES"
          :disabled="!settings.general.ttsEnabled"
        />
      </SettingRow>

      <SettingRow title="麦克风" :desc="micError ?? '选错了会录不到声音，识别为空'">
        <Select v-model="settings.general.micDeviceId" :options="micDevices" />
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="外观">
      <SettingRow title="主题" desc="深色适合长时间练习；亮色适合截图与投屏">
        <Select
          v-model="settings.general.theme"
          :options="[
            { value: 'dark', label: '深色' },
            { value: 'light', label: '亮色' }
          ]"
        />
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="其他">
      <SettingRow title="界面语言">
        <Select
          v-model="settings.general.language"
          :options="[
            { value: 'zh-CN', label: '简体中文' },
            { value: 'en-US', label: 'English' }
          ]"
        />
      </SettingRow>
    </SettingGroup>
  </div>
</template>

<style scoped>
.inline-retry {
  padding: 4px 12px;
  border-radius: var(--r-chip);
  background: var(--chip-hover);
  font-size: 12px;
}
.page {
  padding: 4px 0 32px;
}
</style>
