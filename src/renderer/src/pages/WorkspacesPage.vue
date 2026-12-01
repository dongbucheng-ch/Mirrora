<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AsyncState from '../components/ui/AsyncState.vue'
import ModalDialog from '../components/ui/ModalDialog.vue'
import WorkspaceCreateForm from '../components/WorkspaceCreateForm.vue'
import type { ResumeTemplateDraft } from '../components/WorkspaceCreateForm.vue'
import type { Preset } from '../../../shared/engine'
import { settings } from '../stores/settings'
import {
  createScenario,
  createWorkspaceFromTemplate,
  loadScenarios,
  loadWorkspaces,
  removeWorkspace,
  workspaceState
} from '../stores/workspaces'

const emit = defineEmits<{ (e: 'open', id: string): void }>()

const dialog = ref<'scenario' | 'workspace' | null>(null)
const busy = ref(false)
const createError = ref<string | null>(null)
const scenarioName = ref('')
const scenarioQuestions = ref(8)
const scenarioMinutes = ref(15)

const createPreset = computed<Preset>(() => settings.general.preset)

function openCreate(): void {
  createError.value = null
  dialog.value = 'workspace'
}

async function submitWorkspace(payload: {
  name: string
  preset: Preset
  template: ResumeTemplateDraft
}): Promise<void> {
  if (busy.value) return
  busy.value = true
  createError.value = null
  const created = await createWorkspaceFromTemplate({
    name: payload.name,
    template: payload.template
  })
  busy.value = false
  if (!created) {
    createError.value = workspaceState.error ?? '创建失败'
    return
  }
  dialog.value = null
  emit('open', created.id)
}

async function submitScenario(): Promise<void> {
  const name = scenarioName.value.trim()
  if (!name) return
  const created = await createScenario({
    name,
    config: {
      interview_config: {
        question_count: scenarioQuestions.value,
        duration_minutes: scenarioMinutes.value,
        follow_up_depth: 2
      },
      objectives: [],
      dimensions: []
    }
  })
  if (created) {
    scenarioName.value = ''
    dialog.value = null
  }
}

async function remove(id: string, name: string): Promise<void> {
  if (!window.confirm(`删除空间「${name}」？`)) return
  const ok = await removeWorkspace(id)
  if (ok) return
  if (
    window.confirm(
      `「${name}」还有资料、面试记录或报告，无法直接删除。\n\n强制删除会一并删除其资料、会话与报告，且无法撤销。继续？`
    )
  ) {
    await removeWorkspace(id, true)
  }
}

onMounted(() => {
  void loadWorkspaces()
  void loadScenarios()
})
</script>

<template>
  <div class="page scroll-thin">
    <div class="inner">
      <header class="head">
        <h1>面试空间</h1>
        <p class="head__sub">每个空间是一次求职准备：绑定场景、归集资料、存下面试记录。</p>
      </header>

      <div class="toolbar">
        <span class="toolbar__count tnum">{{ workspaceState.items.length }} 个空间</span>
        <span class="toolbar__gap" />
        <button type="button" class="btn" @click="dialog = 'scenario'">新建场景</button>
        <button type="button" class="btn btn--primary" @click="openCreate">新建空间</button>
      </div>

      <p v-if="!workspaceState.scenarios.length" class="hint">
        还没有场景。场景决定面试的题数、时长与评分维度，先创建一个。
      </p>
      <p v-if="workspaceState.write.message" class="write-msg" :class="workspaceState.write.phase">
        {{ workspaceState.write.message }}
      </p>
      <p v-if="workspaceState.resumeWarning" class="warn-msg">
        {{ workspaceState.resumeWarning }}
      </p>

      <AsyncState
        v-if="workspaceState.read.phase !== 'ready'"
        :state="workspaceState.read"
        @retry="loadWorkspaces"
      />

      <ul v-else class="list">
        <li v-for="w in workspaceState.items" :key="w.id" class="row">
          <button type="button" class="row__main" @click="emit('open', w.id)">
            <strong>{{ w.name }}</strong>
            <span class="row__meta">
              {{ w.scenarioId ? '已绑定场景' : '未绑定场景' }} ·
              {{ w.status === 'active' ? '使用中' : '已归档' }}
            </span>
          </button>
          <div class="row__actions">
            <button type="button" @click="emit('open', w.id)">进入</button>
            <button type="button" class="danger" @click="remove(w.id, w.name)">删除</button>
          </div>
        </li>
      </ul>

      <div v-if="!workspaceState.items.length && workspaceState.read.phase === 'ready'" class="cta">
        <button type="button" class="btn btn--primary" @click="openCreate">新建第一个空间</button>
      </div>
    </div>

    <ModalDialog
      v-if="dialog === 'scenario'"
      title="新建场景"
      confirm-label="创建"
      :confirm-disabled="!scenarioName.trim()"
      @confirm="submitScenario"
      @cancel="dialog = null"
    >
      <label class="field">
        <span class="field__label">场景名称</span>
        <input v-model="scenarioName" placeholder="例如「后端 · 中级」" />
      </label>
      <label class="field">
        <span class="field__label">题目数量</span>
        <input v-model.number="scenarioQuestions" type="number" min="1" max="30" />
      </label>
      <label class="field">
        <span class="field__label">时长（分钟）</span>
        <input v-model.number="scenarioMinutes" type="number" min="5" max="120" />
      </label>
    </ModalDialog>

    <ModalDialog
      v-if="dialog === 'workspace'"
      title="新建面试空间"
      :confirm-disabled="false"
      @cancel="dialog = null"
    >
      <WorkspaceCreateForm
        :preset="createPreset"
        :submitting="busy"
        :error="createError"
        @create="submitWorkspace"
        @cancel="dialog = null"
      />
    </ModalDialog>
  </div>
</template>

<style scoped>
.page {
  height: 100%;
  overflow: auto;
}
.inner {
  max-width: 960px;
  margin: 0 auto;
  padding: 28px 40px 56px;
}
h1 {
  font-size: 32px;
  font-weight: 600;
  letter-spacing: -0.02em;
  margin: 0 0 6px;
}
.head__sub {
  margin: 0 0 22px;
  font-size: 13px;
  color: var(--text-3);
}
.toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
}
.toolbar__count {
  font-size: 13px;
  color: var(--text-3);
}
.toolbar__gap {
  flex: 1;
}
.hint {
  font-size: 13px;
  color: var(--warn);
  margin: 0 0 16px;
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
.list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  border-radius: var(--r-block);
  background: var(--chip);
}
.row__main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-items: flex-start;
  flex: 1 1 auto;
  min-width: 0;
  background: transparent;
  color: var(--text-1);
  text-align: left;
}
.row__meta {
  font-size: 12px;
  color: var(--text-3);
}
.row__actions {
  display: flex;
  gap: 8px;
}
.danger {
  color: var(--danger);
}
.write-msg,
.warn-msg {
  font-size: 12px;
  margin: 0 0 12px;
}
.write-msg.ready {
  color: var(--ok);
}
.write-msg.error,
.warn-msg {
  color: var(--danger);
}
.cta {
  display: flex;
  justify-content: center;
  padding: 32px 0;
}
</style>
