<script setup lang="ts">
import { computed, ref } from 'vue'
import ModalDialog from '../ui/ModalDialog.vue'
import AsyncState from '../ui/AsyncState.vue'
import type { Scenario, ScenarioUsageEntry } from '../../../../shared/engine'
import { failed, loading, type AsyncState as AsyncViewState } from '../../lib/asyncState'

const props = defineProps<{
  scenario: Scenario
  submitting: boolean
  error: string | null
}>()

const emit = defineEmits<{
  (e: 'save', payload: { name: string; version: string; config: Record<string, unknown> }): void
  (e: 'cancel'): void
}>()

const name = ref(props.scenario.name)
const version = ref(props.scenario.version)
const usage = ref<ScenarioUsageEntry[] | null>(null)
const state = ref<AsyncViewState>(loading())
const confirmed = ref(false)

const activeCount = computed(() => usage.value?.filter((w) => w.status === 'active').length ?? 0)
const archivedCount = computed(
  () => usage.value?.filter((w) => w.status === 'archived').length ?? 0
)
const totalCount = computed(() => usage.value?.length ?? 0)

async function loadUsage(): Promise<void> {
  state.value = loading()
  const res = await window.api.scenarioUsage(props.scenario.id)
  if (!res.ok) {
    state.value = failed(res.message)
    usage.value = []
    return
  }
  usage.value = res.data
  state.value =
    res.data.length === 0
      ? { phase: 'empty', message: '还没有任何空间使用这个场景', retryable: false }
      : { phase: 'ready', message: null, retryable: false }
}

void loadUsage()

function submit(): void {
  const trimmed = name.value.trim()
  if (!trimmed || props.submitting || !confirmed.value) return
  emit('save', {
    name: trimmed,
    version: version.value.trim() || props.scenario.version,
    config: props.scenario.config
  })
}

function bumpVersion(): void {
  const parts = version.value.split('.').map((p) => Number.parseInt(p, 10))
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    version.value = `${parts[0]}.${parts[1]}.${parts[2] + 1}`
  }
}
</script>

<template>
  <ModalDialog
    title="编辑全局场景"
    confirm-label="保存"
    :confirm-disabled="!name.trim() || !confirmed || submitting"
    @confirm="submit"
    @cancel="emit('cancel')"
  >
    <p class="warn">
      这是在编辑**全局场景**，不是某个空间自己的配置。保存后所有引用它的空间都会受影响。
    </p>

    <label class="field">
      <span class="field__label">场景名称</span>
      <input v-model="name" />
    </label>

    <label class="field">
      <span class="field__label">版本</span>
      <div class="inline">
        <input v-model="version" />
        <button type="button" class="btn" @click="bumpVersion">+0.0.1</button>
      </div>
    </label>

    <section class="usage">
      <h3 class="usage__title">
        影响范围
        <span v-if="usage" class="usage__count tnum">
          {{ totalCount }} 个空间（使用中 {{ activeCount }} · 已归档 {{ archivedCount }}）
        </span>
      </h3>

      <AsyncState v-if="state.phase !== 'ready'" :state="state" @retry="loadUsage" />

      <ul v-else class="usage__list scroll-thin">
        <li v-for="w in usage" :key="w.id" class="usage__row">
          <span class="usage__name">{{ w.name }}</span>
          <span class="usage__status" :data-status="w.status">
            {{ w.status === 'active' ? '使用中' : '已归档' }}
          </span>
        </li>
      </ul>

      <p class="usage__note">
        已归档的空间同样持有这个场景的引用，重新启用时会读到新配置，所以一并列出。
      </p>
      <p class="usage__note">历史面试不受影响——每场面试读的是创建时的场景快照。</p>
    </section>

    <label class="confirm">
      <input v-model="confirmed" type="checkbox" />
      <span>我已了解上述影响范围</span>
    </label>

    <p v-if="error" class="error">{{ error }}</p>
  </ModalDialog>
</template>

<style scoped>
.warn {
  font-size: 12px;
  color: var(--warn);
  margin: 0 0 14px;
  line-height: 1.6;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 12px;
}
.field__label {
  font-size: 12px;
  color: var(--text-3);
}
.inline {
  display: flex;
  gap: 8px;
}
input {
  flex: 1 1 auto;
  padding: 8px 10px;
  border-radius: var(--r-chip);
  background: var(--chip-input);
  color: var(--text-1);
  font-size: 13px;
}
.usage {
  margin: 4px 0 14px;
  padding: 12px;
  border-radius: var(--r-chip);
  background: var(--bg-inset);
}
.usage__title {
  font-size: 12px;
  color: var(--text-2);
  margin: 0 0 8px;
  display: flex;
  gap: 8px;
  align-items: baseline;
}
.usage__count {
  font-weight: 400;
  color: var(--text-3);
}
.usage__list {
  list-style: none;
  margin: 0 0 8px;
  padding: 0;
  max-height: 180px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.usage__row {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
  padding: 4px 6px;
  border-radius: var(--r-chip);
  background: var(--chip);
}
.usage__name {
  color: var(--text-1);
}
.usage__status[data-status='archived'] {
  color: var(--text-4);
}
.usage__status[data-status='active'] {
  color: var(--ok-text);
}
.usage__note {
  font-size: 11.5px;
  color: var(--text-3);
  margin: 4px 0 0;
}
.confirm {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-2);
}
.error {
  font-size: 12px;
  color: var(--danger);
  margin: 8px 0 0;
}
</style>
