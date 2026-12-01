<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AsyncState from '../components/ui/AsyncState.vue'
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
const showScenarioForm = ref(false)

const active = computed(() => activeWorkspace())

async function submit(): Promise<void> {
  const name = newName.value.trim()
  if (!name || busy.value) return
  busy.value = true
  const created = await createWorkspace({ name, scenarioId: newScenarioId.value })
  busy.value = false
  if (created) {
    newName.value = ''
    newScenarioId.value = null
    selectWorkspace(created.id)
  }
}

async function submitScenario(): Promise<void> {
  const name = newScenarioName.value.trim()
  if (!name) return
  const created = await createScenario({ name })
  if (created) {
    newScenarioName.value = ''
    showScenarioForm.value = false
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

      <div class="scenario-bar">
        <span class="scenario-bar__label">场景</span>
        <span v-if="!workspaceState.scenarios.length" class="scenario-bar__empty">
          还没有场景，先创建一个才能开始面试。
        </span>
        <button v-else type="button" class="link" @click="showScenarioForm = !showScenarioForm">
          {{ showScenarioForm ? '收起' : '新建场景' }}
        </button>
        <button
          v-if="!workspaceState.scenarios.length"
          type="button"
          class="link"
          @click="showScenarioForm = true"
        >
          新建场景
        </button>
      </div>

      <form v-if="showScenarioForm" class="create" @submit.prevent="submitScenario">
        <input v-model="newScenarioName" placeholder="场景名称，例如「后端 · 中级」" />
        <button type="submit" :disabled="!newScenarioName.trim()">创建场景</button>
      </form>

      <form class="create" @submit.prevent="submit">
        <input v-model="newName" placeholder="工作区名称，例如「字节 · 后端」" />
        <select v-model="newScenarioId">
          <option :value="null">不绑定场景</option>
          <option v-for="s in workspaceState.scenarios" :key="s.id" :value="s.id">
            {{ s.name }} v{{ s.version }}
          </option>
        </select>
        <button type="submit" :disabled="!newName.trim() || busy">新建</button>
      </form>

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
.scenario-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  font-size: 13px;
  color: var(--text-3);
}
.scenario-bar__empty {
  color: var(--warn);
}
.link {
  background: none;
  color: var(--accent);
  font-size: 12px;
  padding: 0;
}
.create {
  display: flex;
  gap: 8px;
  margin-bottom: 20px;
}
.create input {
  flex: 1;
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
