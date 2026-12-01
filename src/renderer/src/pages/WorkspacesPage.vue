<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AsyncState from '../components/ui/AsyncState.vue'
import ModalDialog from '../components/ui/ModalDialog.vue'
import {
  activeWorkspace,
  createScenario,
  createWorkspace,
  loadScenarios,
  loadWorkspaces,
  removeWorkspace,
  selectWorkspace,
  workspaceState
} from '../stores/workspaces'

const emit = defineEmits<{ (e: 'open', id: string): void }>()

const newName = ref('')
const newScenarioId = ref<string | null>(null)
const busy = ref(false)
const newScenarioName = ref('')
const dialog = ref<'scenario' | 'workspace' | null>(null)
const newScenarioQuestions = ref(8)
const newScenarioMinutes = ref(15)

const active = computed(() => activeWorkspace())

function openWorkspaceDialog(): void {
  dialog.value = 'workspace'
}

function openScenarioDialog(): void {
  dialog.value = 'scenario'
}

async function submit(): Promise<void> {
  const name = newName.value.trim()
  if (!name || busy.value) return
  busy.value = true
  const created = await createWorkspace({ name, scenarioId: newScenarioId.value })
  busy.value = false
  if (created) {
    newName.value = ''
    newScenarioId.value = null
    dialog.value = null
    selectWorkspace(created.id)
  }
}

async function submitScenario(): Promise<void> {
  const name = newScenarioName.value.trim()
  if (!name) return
  const created = await createScenario({
    name,
    config: {
      interview_config: {
        question_count: newScenarioQuestions.value,
        duration_minutes: newScenarioMinutes.value,
        follow_up_depth: 2
      },
      objectives: [],
      dimensions: []
    }
  })
  if (created) {
    newScenarioName.value = ''
    dialog.value = null
    newScenarioId.value = created.id
  }
}

async function remove(id: string, name: string): Promise<void> {
  if (!window.confirm(`删除工作区「${name}」？`)) return
  const ok = await removeWorkspace(id)
  if (ok) return
  if (
    window.confirm(
      `「${name}」还有资料，无法直接删除。\n\n强制删除会一并删除其资料、会话与报告，且无法撤销。继续？`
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
      <h1>工作区</h1>

      <div class="toolbar">
        <span class="toolbar__count tnum">{{ workspaceState.items.length }} 个工作区</span>
        <span class="toolbar__gap" />
        <button type="button" class="btn" @click="openScenarioDialog">新建场景</button>
        <button type="button" class="btn" @click="openWorkspaceDialog">新建工作区</button>
      </div>

      <p v-if="!workspaceState.scenarios.length" class="hint">
        还没有场景。场景决定面试的题数、时长与评分维度，先创建一个。
      </p>

      <AsyncState
        v-if="workspaceState.read.phase !== 'ready'"
        :state="workspaceState.read"
        @retry="loadWorkspaces"
      />
      <p v-if="workspaceState.write.message" class="write-msg" :class="workspaceState.write.phase">
        {{ workspaceState.write.message }}
      </p>

      <ul v-if="workspaceState.items.length" class="list">
        <li
          v-for="w in workspaceState.items"
          :key="w.id"
          :class="{ active: w.id === active?.id }"
          @click="selectWorkspace(w.id)"
        >
          <div class="main">
            <strong>{{ w.name }}</strong>
            <span class="meta">
              {{ w.scenarioId ? '已绑定场景' : '未绑定场景' }} ·
              {{ w.status === 'active' ? '使用中' : '已归档' }}
            </span>
          </div>
          <div class="actions">
            <button type="button" @click.stop="emit('open', w.id)">进入</button>
            <button type="button" class="danger" @click.stop="remove(w.id, w.name)">删除</button>
          </div>
        </li>
      </ul>
    </div>

    <ModalDialog
      v-if="dialog === 'scenario'"
      title="新建场景"
      confirm-label="创建"
      :confirm-disabled="!newScenarioName.trim()"
      @confirm="submitScenario"
      @cancel="dialog = null"
    >
      <label class="field">
        <span class="field__label">场景名称</span>
        <input v-model="newScenarioName" placeholder="例如「后端 · 中级」" />
      </label>
      <label class="field">
        <span class="field__label">题目数量</span>
        <input v-model.number="newScenarioQuestions" type="number" min="1" max="30" />
      </label>
      <label class="field">
        <span class="field__label">时长（分钟）</span>
        <input v-model.number="newScenarioMinutes" type="number" min="5" max="120" />
      </label>
    </ModalDialog>

    <ModalDialog
      v-if="dialog === 'workspace'"
      title="新建工作区"
      confirm-label="创建"
      :confirm-disabled="!newName.trim()"
      @confirm="submit"
      @cancel="dialog = null"
    >
      <label class="field">
        <span class="field__label">工作区名称</span>
        <input v-model="newName" placeholder="例如「字节 · 后端」" />
      </label>
      <label class="field">
        <span class="field__label">绑定场景</span>
        <select v-model="newScenarioId">
          <option :value="null">不绑定场景</option>
          <option v-for="sc in workspaceState.scenarios" :key="sc.id" :value="sc.id">
            {{ sc.name }} v{{ sc.version }}
          </option>
        </select>
      </label>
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
  margin: 0 0 24px;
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
.list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 18px;
  border-radius: var(--r-block);
  background: var(--chip);
  cursor: pointer;
}
.list li.active {
  outline: 1px solid var(--accent);
}
.main {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.meta {
  font-size: 12px;
  opacity: 0.6;
}
.actions {
  display: flex;
  gap: 8px;
}
.danger {
  color: var(--danger);
}
.write-msg {
  font-size: 12px;
  margin: 0 0 12px;
}
.write-msg.ready {
  color: var(--ok);
}
.write-msg.error {
  color: var(--danger);
}
</style>
