<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { DocKind, Preset, FollowupLevel, InterviewSession } from '../types'
import { createSession, updateSession, toSession } from '../stores/sessions'
import {
  state,
  activeProfile,
  loadProfiles,
  ingestDocuments,
  ingestFolder
} from '../stores/documents'
import { wizard, resetWizard } from '../stores/wizard'

const emit = defineEmits<{
  (e: 'done', session: InterviewSession): void
  (e: 'cancel'): void
  (e: 'open-rag'): void
}>()

const STEPS = ['准备资料', '面试配置', '命名并开始']

const step = computed({
  get: () => wizard.step,
  set: (v: number) => (wizard.step = v)
})

const docs = computed(() => state.documents)
const jdDocs = computed(() => docs.value.filter((d) => d.kind === 'jd'))
const resumeDocs = computed(() => docs.value.filter((d) => d.kind === 'resume'))
const qaDocs = computed(() => docs.value.filter((d) => d.kind === 'qa'))
const allReady = computed(
  () => docs.value.length > 0 && docs.value.every((d) => d.status === 'ready')
)
const readyCount = computed(() => docs.value.filter((d) => d.status === 'ready').length)
const canNext1 = computed(
  () =>
    !!activeProfile.value &&
    jdDocs.value.length > 0 &&
    resumeDocs.value.length > 0 &&
    allReady.value
)

const role = computed({
  get: () => wizard.role,
  set: (v: string) => (wizard.role = v)
})
const preset = computed({
  get: () => wizard.preset,
  set: (v: Preset) => (wizard.preset = v)
})
const followup = computed({
  get: () => wizard.followup,
  set: (v: FollowupLevel) => (wizard.followup = v)
})
const name = computed({
  get: () => wizard.name,
  set: (v: string) => (wizard.name = v)
})
const nameTouched = computed({
  get: () => wizard.nameTouched,
  set: (v: boolean) => (wizard.nameTouched = v)
})

const ROLE_PRESETS = ['后端开发工程师', '前端开发工程师', '全栈工程师', '算法工程师', '产品经理']
const PRESETS = [
  { value: 'quick' as Preset, label: '精简', desc: '8 题 · 约 10 分钟' },
  { value: 'standard' as Preset, label: '标准', desc: '15 题 · 约 25 分钟' }
]
const FOLLOWUP = [
  { value: 'gentle' as FollowupLevel, label: '温和', desc: '不追问' },
  { value: 'standard' as FollowupLevel, label: '标准', desc: '每题最多追 1 层' },
  { value: 'pressure' as FollowupLevel, label: '压力', desc: '最多追 3 层' }
]

const submitting = computed({
  get: () => wizard.submitting,
  set: (v: boolean) => (wizard.submitting = v)
})
const error = computed({
  get: () => wizard.error,
  set: (v: string | null) => (wizard.error = v)
})

const suggested = computed(() => {
  if (role.value) {
    const d = new Date()
    return role.value + ' · ' + (d.getMonth() + 1) + '/' + d.getDate()
  }
  return ''
})

const finalName = computed(() => (nameTouched.value && name.value.trim()) || suggested.value)

const nameError = computed(() => {
  if (!finalName.value) return '需要一个名字，用来区分不同公司的面试'
  if (finalName.value.length > 24) return '名字不要超过 24 个字'
  if (finalName.value.length < 2) return '至少 2 个字'
  return ''
})

const canFinish = computed(() => !nameError.value && !submitting.value)

function next(): void {
  if (step.value === 0 && !canNext1.value) return
  if (step.value === 1 && !role.value.trim()) return
  step.value = Math.min(2, step.value + 1)
}

function back(): void {
  if (step.value === 0) {
    resetWizard()
    emit('cancel')
  } else {
    step.value -= 1
  }
}

function openLibrary(): void {
  emit('open-rag')
}

const importKind = ref<DocKind>('resume')
const importing = ref(false)
const importMessage = ref<string | null>(null)

const IMPORT_KINDS: { value: DocKind; label: string }[] = [
  { value: 'jd', label: 'JD' },
  { value: 'resume', label: '简历' },
  { value: 'qa', label: '题库' }
]

async function importFiles(): Promise<void> {
  if (!activeProfile.value) return
  const picked = await window.api.pickFiles()
  if (!picked.ok || picked.data.paths.length === 0) return
  importing.value = true
  const res = await ingestDocuments(importKind.value, picked.data.paths)
  importing.value = false
  importMessage.value = res.ok ? '导入完成' : (res.message ?? '导入失败')
}

async function importDirectory(): Promise<void> {
  if (!activeProfile.value) return
  const picked = await window.api.pickDirectory()
  if (!picked.ok || picked.data.paths.length === 0) return
  importing.value = true
  const res = await ingestFolder(importKind.value, picked.data.paths[0])
  importing.value = false
  if (!res.ok) {
    importMessage.value = res.message ?? '导入失败'
    return
  }
  importMessage.value =
    res.failed > 0 ? `导入 ${res.imported} 份，${res.failed} 份失败` : `导入 ${res.imported} 份`
}

async function finish(): Promise<void> {
  if (!canFinish.value) return
  submitting.value = true
  error.value = null
  try {
    let s: InterviewSession | null = null
    if (activeProfile.value) {
      await updateSession(activeProfile.value.id, {
        name: finalName.value,
        role: role.value.trim()
      })
      s = (await createSessionForActive()) ?? null
    } else {
      s = await createSession({
        name: finalName.value,
        role: role.value.trim(),
        preset: preset.value
      })
    }
    if (!s) {
      error.value = '创建档案失败，请检查本地引擎是否正常'
      return
    }
    resetWizard()
    emit('done', s)
  } finally {
    submitting.value = false
  }
}

async function createSessionForActive(): Promise<InterviewSession | null> {
  await loadProfiles()
  const p = activeProfile.value
  return p ? toSession(p) : null
}

function onNameFocus(): void {
  if (!nameTouched.value) {
    name.value = suggested.value
    nameTouched.value = true
  }
}

onMounted(() => {
  void loadProfiles()
})
</script>

<template>
  <div class="wizard">
    <nav class="steps">
      <div
        v-for="(s, i) in STEPS"
        :key="s"
        class="steps__item"
        :class="{ 'steps__item--on': i === step, 'steps__item--done': i < step }"
      >
        <span class="steps__num tnum">{{ i < step ? '✓' : i + 1 }}</span>
        <span class="steps__label">{{ s }}</span>
        <span v-if="i < STEPS.length - 1" class="steps__line" />
      </div>
    </nav>

    <div class="body scroll-thin">
      <div v-if="step === 0" class="pane">
        <header class="pane__head">
          <h2 class="pane__title">准备这次面试要用的资料</h2>
          <p class="pane__desc">
            JD 和简历是出题与评分的依据。资料在资料库里导入和管理，这里只检查是否齐备。
          </p>
        </header>

        <div class="import">
          <label class="import__kind">
            <span>导入类型</span>
            <select v-model="importKind">
              <option v-for="k in IMPORT_KINDS" :key="k.value" :value="k.value">
                {{ k.label }}
              </option>
            </select>
          </label>
          <button type="button" class="btn" :disabled="importing" @click="importFiles">
            选择文件
          </button>
          <button type="button" class="btn" :disabled="importing" @click="importDirectory">
            选择文件夹
          </button>
          <span v-if="importMessage" class="import__msg">{{ importMessage }}</span>
        </div>

        <div class="slots">
          <section class="slot" :class="{ 'slot--empty': jdDocs.length === 0 }">
            <div class="slot__head">
              <span class="slot__label">JD <em class="slot__req">必需</em></span>
              <span class="slot__hint">目标岗位的招聘描述</span>
              <span class="slot__count tnum">{{ jdDocs.length }} 份</span>
            </div>
            <p v-if="jdDocs.length === 0" class="slot__empty">还没有 JD</p>
            <ul v-else class="files">
              <li v-for="f in jdDocs" :key="f.id" class="file">
                <span class="file__ico" :data-status="f.status" />
                <span class="file__name">{{ f.filename }}</span>
                <span class="file__done">{{ f.status === 'ready' ? '已就绪' : f.status }}</span>
              </li>
            </ul>
          </section>

          <section class="slot" :class="{ 'slot--empty': resumeDocs.length === 0 }">
            <div class="slot__head">
              <span class="slot__label">简历 <em class="slot__req">必需</em></span>
              <span class="slot__hint">你的简历，支持多份</span>
              <span class="slot__count tnum">{{ resumeDocs.length }} 份</span>
            </div>
            <p v-if="resumeDocs.length === 0" class="slot__empty">还没有简历</p>
            <ul v-else class="files">
              <li v-for="f in resumeDocs" :key="f.id" class="file">
                <span class="file__ico" :data-status="f.status" />
                <span class="file__name">{{ f.filename }}</span>
                <span class="file__done">{{ f.status === 'ready' ? '已就绪' : f.status }}</span>
              </li>
            </ul>
          </section>

          <section class="slot" :class="{ 'slot--empty': qaDocs.length === 0 }">
            <div class="slot__head">
              <span class="slot__label">问答资料</span>
              <span class="slot__hint">可选，有它评分才有标准答案可对照</span>
              <span class="slot__count tnum">{{ qaDocs.length }} 份</span>
            </div>
            <p v-if="qaDocs.length === 0" class="slot__empty">还没有问答资料</p>
            <ul v-else class="files">
              <li v-for="f in qaDocs" :key="f.id" class="file">
                <span class="file__ico" :data-status="f.status" />
                <span class="file__name">{{ f.filename }}</span>
                <span class="file__done">{{ f.status === 'ready' ? '已就绪' : f.status }}</span>
              </li>
            </ul>
          </section>
        </div>

        <div class="pane__actions">
          <button class="btn btn--primary" @click="openLibrary">打开资料库导入</button>
          <span class="pane__hint">导入完成后回到这里，状态会自动刷新</span>
        </div>

        <p class="pane__foot" :class="{ 'pane__foot--ok': canNext1 }">
          <span class="dot" :class="canNext1 ? 'dot--ok' : 'dot--bad'" />
          <template v-if="!activeProfile">还没有档案，去资料库创建并导入</template>
          <template v-else-if="jdDocs.length === 0">还缺 JD，无法继续</template>
          <template v-else-if="resumeDocs.length === 0">还缺简历，无法继续</template>
          <template v-else-if="!allReady">还有 {{ docs.length - readyCount }} 份在解析中…</template>
          <template v-else>资料齐了，可以下一步</template>
        </p>
      </div>

      <div v-else-if="step === 1" class="pane">
        <header class="pane__head">
          <h2 class="pane__title">这次面试怎么进行</h2>
          <p class="pane__desc">岗位名用于出题时对齐 JD 关键词，之后可以改。</p>
        </header>

        <div class="field">
          <label class="field__label">岗位名称</label>
          <input
            v-model="role"
            class="input field__input"
            placeholder="例如：后端开发工程师"
            spellcheck="false"
          />
          <div class="chips">
            <button
              v-for="r in ROLE_PRESETS"
              :key="r"
              class="chips__item"
              :class="{ 'chips__item--on': role === r }"
              @click="role = r"
            >
              {{ r }}
            </button>
          </div>
        </div>

        <div class="field">
          <label class="field__label">面试长度</label>
          <div class="cards">
            <button
              v-for="p in PRESETS"
              :key="p.value"
              class="card"
              :class="{ 'card--on': preset === p.value }"
              @click="preset = p.value"
            >
              <span class="card__title">{{ p.label }}</span>
              <span class="card__desc">{{ p.desc }}</span>
            </button>
          </div>
        </div>

        <div class="field">
          <label class="field__label">追问强度</label>
          <div class="cards">
            <button
              v-for="f in FOLLOWUP"
              :key="f.value"
              class="card"
              :class="{ 'card--on': followup === f.value }"
              @click="followup = f.value"
            >
              <span class="card__title">{{ f.label }}</span>
              <span class="card__desc">{{ f.desc }}</span>
            </button>
          </div>
        </div>
      </div>

      <div v-else class="pane">
        <header class="pane__head">
          <h2 class="pane__title">给这次面试起个名字</h2>
          <p class="pane__desc">这个名字会出现在报告标题和历史记录里。建议写成「公司 · 岗位」。</p>
        </header>

        <div class="field">
          <label class="field__label">会话名称</label>
          <input
            v-model="name"
            class="input field__input field__input--lg"
            :class="{ 'field__input--bad': nameTouched && nameError }"
            :placeholder="suggested || '例如：字节 · 后端开发'"
            spellcheck="false"
            @focus="onNameFocus"
          />
          <p v-if="nameTouched && nameError" class="field__err">{{ nameError }}</p>
          <p v-else class="field__hint">最多 24 个字</p>
        </div>

        <div class="summary">
          <div class="summary__row">
            <span class="summary__k">岗位</span>
            <span class="summary__v">{{ role || '未填' }}</span>
          </div>
          <div class="summary__row">
            <span class="summary__k">资料</span>
            <span class="summary__v tnum">
              JD {{ jdDocs.length }} · 简历 {{ resumeDocs.length }} · 问答 {{ qaDocs.length }}
            </span>
          </div>
          <div class="summary__row">
            <span class="summary__k">长度</span>
            <span class="summary__v">
              {{ PRESETS.find((p) => p.value === preset)?.label }}
              · {{ PRESETS.find((p) => p.value === preset)?.desc }}
            </span>
          </div>
          <div class="summary__row">
            <span class="summary__k">追问</span>
            <span class="summary__v">
              {{ FOLLOWUP.find((f) => f.value === followup)?.label }}
              · {{ FOLLOWUP.find((f) => f.value === followup)?.desc }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <footer class="foot">
      <button class="btn btn--ghost" @click="back">
        {{ step === 0 ? '取消' : '上一步' }}
      </button>
      <span class="foot__gap" />
      <span class="foot__step tnum">第 {{ step + 1 }} / 3 步</span>
      <button
        v-if="step < 2"
        class="btn btn--primary"
        :disabled="(step === 0 && !canNext1) || (step === 1 && !role.trim())"
        @click="next"
      >
        下一步
      </button>
      <button v-else class="btn btn--primary" :disabled="!canFinish" @click="finish">
        开始面试
      </button>
    </footer>
  </div>
</template>

<style scoped>
.wizard {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.steps {
  display: flex;
  align-items: center;
  gap: 0;
  padding: 14px 26px 12px;
  flex: 0 0 auto;
  border-bottom: 1px solid var(--stroke-1);
}

.steps__item {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 0 1 auto;
  min-width: 0;
}

.steps__num {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--chip);
  color: var(--text-3);
  font-size: 11px;
  font-weight: 600;
  flex: 0 0 auto;
  transition:
    background-color 0.2s var(--ease),
    color 0.2s var(--ease);
}

.steps__label {
  font-size: 12.5px;
  color: var(--text-3);
  white-space: nowrap;
  transition: color 0.2s var(--ease);
}

.steps__item--on .steps__num {
  background: var(--accent);
  color: var(--accent-ink);
}

.steps__item--on .steps__label {
  color: var(--text-1);
  font-weight: 500;
}

.steps__item--done .steps__num {
  background: color-mix(in srgb, var(--ok) 20%, transparent);
  color: var(--ok);
}

.steps__item--done .steps__label {
  color: var(--text-2);
}

.steps__line {
  width: 34px;
  height: 1px;
  margin: 0 12px;
  background: var(--stroke-2);
  flex: 0 0 auto;
}

.body {
  flex: 1 1 auto;
  min-height: 0;
}

.import {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}
.import__kind {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.import__msg {
  font-size: 12px;
  opacity: 0.75;
}
.pane {
  max-width: 620px;
  margin: 0 auto;
  padding: 26px 26px 40px;
}

.pane__head {
  margin-bottom: 22px;
}

.pane__title {
  margin: 0;
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.pane__desc {
  margin: 7px 0 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--text-3);
}

.slots {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.slot {
  border-radius: var(--r-card);
  background: var(--bg-inset);
  border: 1px solid var(--stroke-1);
  padding: 12px 13px;
}

.slot--empty {
  border-style: dashed;
  border-color: var(--stroke-2);
}

.slot__head {
  display: flex;
  align-items: baseline;
  gap: 9px;
  min-width: 0;
}

.slot__label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
  flex: 0 0 auto;
}

.slot__req {
  font-style: normal;
  height: 15px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  border-radius: 4px;
  background: color-mix(in srgb, var(--warn) 18%, transparent);
  color: var(--warn);
  font-size: 10px;
  font-weight: 600;
}

.slot__hint {
  font-size: 11.5px;
  color: var(--text-3);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.slot__add {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  flex: 0 0 auto;
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  background: var(--chip);
  color: var(--text-2);
  font-size: 11.5px;
  transition:
    background-color 0.15s var(--ease),
    color 0.15s var(--ease);
}

.slot__add:hover {
  background: var(--chip-hover);
  color: var(--text-1);
}

.files {
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.file {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 7px;
  border-radius: 8px;
  background: var(--chip);
  font-size: 12px;
}

.file__ico {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  flex: 0 0 auto;
  color: var(--text-3);
  background: var(--chip-hover);
}

.file__ico[data-status='ready'] {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 16%, transparent);
}

.file__name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-1);
}

.file__size {
  font-size: 11px;
  color: var(--text-3);
  flex: 0 0 auto;
}

.file__prog {
  font-size: 11px;
  color: var(--accent-hi);
  min-width: 32px;
  text-align: right;
  flex: 0 0 auto;
}

.file__done {
  font-size: 10.5px;
  color: var(--ok);
  flex: 0 0 auto;
}

.file__del {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  color: var(--text-4);
  flex: 0 0 auto;
}

.file__del:hover {
  background: color-mix(in srgb, var(--danger) 16%, transparent);
  color: var(--danger);
}

.slot__empty {
  margin: 10px 0 2px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-4);
}

.pane__foot {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 18px 0 0;
  font-size: 12px;
  color: var(--text-3);
}

.pane__foot--ok {
  color: var(--text-2);
}

.field {
  margin-bottom: 22px;
}

.field__label {
  display: block;
  margin-bottom: 8px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-2);
}

.field__input {
  width: 100%;
}

.field__input--lg {
  height: 38px;
  font-size: 15px;
}

.field__input--bad {
  border-color: color-mix(in srgb, var(--danger) 50%, transparent);
}

.field__hint,
.field__err {
  margin: 6px 0 0;
  font-size: 11.5px;
}

.field__hint {
  color: var(--text-4);
}

.field__err {
  color: var(--danger);
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 9px;
}

.chips__item {
  height: 25px;
  padding: 0 10px;
  border-radius: var(--r-pill);
  background: var(--chip);
  color: var(--text-2);
  font-size: 11.5px;
  transition:
    background-color 0.15s var(--ease),
    color 0.15s var(--ease);
}

.chips__item:hover {
  background: var(--chip-hover);
  color: var(--text-1);
}

.chips__item--on {
  background: var(--accent-dim);
  color: var(--accent-hi);
  box-shadow: inset 0 0 0 1px var(--accent-line);
}

.cards {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 11px;
  border-radius: var(--r-block);
  background: var(--bg-inset);
  border: 1px solid var(--stroke-1);
  text-align: left;
  transition:
    border-color 0.16s var(--ease),
    background-color 0.16s var(--ease);
}

.card:hover {
  border-color: var(--stroke-2);
}

.card--on {
  border-color: var(--accent-line);
  background: var(--accent-dim);
}

.card__title {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
}

.card--on .card__title {
  color: var(--accent-hi);
}

.card__desc {
  font-size: 11px;
  color: var(--text-3);
}

.summary {
  border-radius: var(--r-card);
  background: var(--bg-inset);
  border: 1px solid var(--stroke-1);
  padding: 4px 13px;
}

.summary__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  padding: 9px 0;
  border-bottom: 1px solid var(--stroke-1);
}

.summary__row:last-child {
  border-bottom: 0;
}

.summary__k {
  font-size: 12px;
  color: var(--text-3);
  flex: 0 0 auto;
}

.summary__v {
  font-size: 12.5px;
  color: var(--text-1);
  text-align: right;
}

.foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 26px;
  border-top: 1px solid var(--stroke-1);
  background: color-mix(in srgb, var(--bg-panel) 70%, transparent);
}

.foot__gap {
  flex: 1 1 auto;
}

.foot__step {
  font-size: 11.5px;
  color: var(--text-4);
}
</style>
