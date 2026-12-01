<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AsyncState from '../components/ui/AsyncState.vue'
import {
  activeWorkspace,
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
  max-width: 820px;
  margin: 0 auto;
  padding: 32px 24px;
}
h1 {
  font-size: 20px;
  margin: 0 0 20px;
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
  padding: 14px 16px;
  border-radius: 10px;
  background: var(--surface-2);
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
  color: var(--danger, #e5534b);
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
