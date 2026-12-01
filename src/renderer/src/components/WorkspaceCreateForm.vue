<script setup lang="ts">
import { ref } from 'vue'
import type { Preset } from '../../../shared/engine'

export interface ResumeTemplateDraft {
  name: string
  experience: string
  education: string
  projects: string
  skills: string
}

const props = defineProps<{
  preset: Preset
  submitting: boolean
  error: string | null
}>()

const emit = defineEmits<{
  (e: 'create', payload: { name: string; preset: Preset; template: ResumeTemplateDraft }): void
  (e: 'cancel'): void
}>()

const blank = (): ResumeTemplateDraft => ({
  name: '',
  experience: '',
  education: '',
  projects: '',
  skills: ''
})

const mode = ref<'blank' | 'import' | 'template'>('blank')
const name = ref('')
const preset = ref<Preset>(props.preset)
const template = ref<ResumeTemplateDraft>(blank())

const MODES: { value: 'blank' | 'import' | 'template'; label: string; hint: string }[] = [
  { value: 'blank', label: '空白', hint: '先建空间，之后再补资料' },
  { value: 'import', label: '导入已有资料', hint: '建好后到资料区选择文件' },
  { value: 'template', label: '从简历模板开始', hint: '填写经历，自动生成简历资料' }
]

const PRESETS: { value: Preset; label: string }[] = [
  { value: 'quick', label: '快速 8 题' },
  { value: 'standard', label: '标准 15 题' }
]

const TEMPLATE_FIELDS: { key: keyof ResumeTemplateDraft; label: string; rows: number }[] = [
  { key: 'experience', label: '个人经历', rows: 3 },
  { key: 'education', label: '教育背景', rows: 2 },
  { key: 'projects', label: '项目经历', rows: 4 },
  { key: 'skills', label: '技能', rows: 2 }
]

function submit(): void {
  const trimmed = name.value.trim()
  if (!trimmed || props.submitting) return
  emit('create', {
    name: trimmed,
    preset: preset.value,
    template: mode.value === 'template' ? template.value : blank()
  })
}
</script>

<template>
  <form class="create" @submit.prevent="submit">
    <div class="create__modes">
      <button
        v-for="m in MODES"
        :key="m.value"
        type="button"
        class="mode"
        :class="{ 'mode--on': mode === m.value }"
        @click="mode = m.value"
      >
        <span class="mode__label">{{ m.label }}</span>
        <span class="mode__hint">{{ m.hint }}</span>
      </button>
    </div>

    <label class="field">
      <span class="field__label">空间名称</span>
      <input v-model="name" placeholder="例如「字节 · 后端」" autofocus />
    </label>

    <label class="field">
      <span class="field__label">面试长度</span>
      <select v-model="preset">
        <option v-for="p in PRESETS" :key="p.value" :value="p.value">{{ p.label }}</option>
      </select>
    </label>

    <p v-if="mode === 'template'" class="field__hint">
      使用应用内置模板，不联网。全部留空也能创建空间，只是不会生成简历资料。
    </p>

    <template v-if="mode === 'template'">
      <label class="field">
        <span class="field__label">姓名（可选）</span>
        <input v-model="template.name" placeholder="用于简历标题" />
      </label>
      <label v-for="f in TEMPLATE_FIELDS" :key="f.key" class="field">
        <span class="field__label">{{ f.label }}</span>
        <textarea v-model="template[f.key]" :rows="f.rows" />
      </label>
    </template>

    <p v-if="error" class="error">{{ error }}</p>

    <div class="create__foot">
      <button type="button" class="btn" @click="emit('cancel')">取消</button>
      <button type="submit" class="btn btn--primary" :disabled="!name.trim() || submitting">
        {{ submitting ? '创建中…' : '创建空间' }}
      </button>
    </div>
  </form>
</template>

<style scoped>
.create {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.create__modes {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.mode {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px;
  border-radius: var(--r-block);
  background: var(--chip);
  text-align: left;
  color: var(--text-2);
}
.mode--on {
  outline: 1px solid var(--accent);
  color: var(--text-1);
}
.mode__label {
  font-size: 13px;
  font-weight: 600;
}
.mode__hint {
  font-size: 11px;
  color: var(--text-3);
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.field__label {
  font-size: 12px;
  color: var(--text-3);
}
.field__hint {
  font-size: 12px;
  color: var(--text-3);
  margin: 0;
}
input,
select,
textarea {
  padding: 8px 10px;
  border-radius: var(--r-chip);
  background: var(--chip-input);
  color: var(--text-1);
  font-size: 13px;
  resize: vertical;
}
.error {
  font-size: 12px;
  color: var(--danger);
  margin: 0;
}
.create__foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 4px;
}
</style>
