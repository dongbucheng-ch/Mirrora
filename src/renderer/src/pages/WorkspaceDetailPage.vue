<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import AsyncState from '../components/ui/AsyncState.vue'
import ModalDialog from '../components/ui/ModalDialog.vue'
import DocumentArea from '../components/workspace/DocumentArea.vue'
import { documentState, loadDocuments } from '../stores/documents'
import {
  bindScenario,
  loadScenarios,
  loadWorkspaces,
  scenarioById,
  selectWorkspace,
  workspaceById,
  workspaceState
} from '../stores/workspaces'
import { loadSessionRecords, recordsState } from '../stores/sessionRecords'
import { evaluateReadiness, latestSession } from '../lib/workspaceReadiness'
import { stateLabel } from '../lib/sessionList'
import type { Preset } from '../../../shared/engine'
import { settings } from '../stores/settings'

const props = defineProps<{ workspaceId: string }>()

const emit = defineEmits<{
  (e: 'back'): void
  (e: 'start', workspaceId: string, name: string, scoringEnabled: boolean): void
  (e: 'open-records', workspaceId: string): void
  (e: 'open-report', sessionId: string): void
  (e: 'edit-scenario', scenarioId: string): void
}>()

const workspace = computed(() => workspaceById(props.workspaceId))
const scenario = computed(() => scenarioById(workspace.value?.scenarioId ?? null))
const docs = computed(() => documentState.documents)
const readiness = computed(() =>
  evaluateReadiness({
    scenarioBound: Boolean(workspace.value?.scenarioId),
    documents: docs.value
  })
)

const preset = computed<Preset>(() => settings.general.preset)

const recent = computed(() => latestSession(recordsState.items))

const switching = ref(false)
const scoringEnabled = ref(false)
const pickerOpen = ref(false)
const pendingScenarioId = ref<string>('')

const scenarioOptions = computed(() =>
  workspaceState.scenarios
    .filter((s) => s.id !== workspace.value?.scenarioId)
    .map((s) => ({ id: s.id, label: `${s.name} v${s.version}` }))
)

const statusText = computed(() => {
  if (!workspace.value) return ''
  return workspace.value.status === 'active' ? '使用中' : '已归档'
})

const docSummary = computed(() => {
  const counts = { jd: 0, resume: 0, qa: 0, pending: 0, failed: 0 }
  for (const d of docs.value) {
    counts[d.kind] += 1
    if (d.status !== 'ready' && d.status !== 'failed') counts.pending += 1
    if (d.status === 'failed') counts.failed += 1
  }
  return counts
})

async function loadScoringFlag(): Promise<void> {
  const res = await window.api.settingsGetInterview()
  if (res.ok) scoringEnabled.value = res.data.scoringEnabled
}

async function refresh(): Promise<void> {
  await loadScoringFlag()
  await loadWorkspaces()
  await loadScenarios()
  selectWorkspace(props.workspaceId)
  await loadDocuments(props.workspaceId)
  await loadSessionRecords(props.workspaceId)
}

onMounted(refresh)
watch(() => props.workspaceId, refresh)

function openPicker(): void {
  pendingScenarioId.value = scenarioOptions.value[0]?.id ?? ''
  pickerOpen.value = true
}

async function applyScenario(): Promise<void> {
  if (!workspace.value || !pendingScenarioId.value) return
  if (
    !window.confirm(
      '切换场景只影响之后新建的面试；历史面试保留创建时的场景快照，不会跟着变。继续？'
    )
  )
    return
  switching.value = true
  const ok = await bindScenario(workspace.value.id, pendingScenarioId.value)
  switching.value = false
  if (ok) pickerOpen.value = false
}

async function unbindScenario(): Promise<void> {
  if (!workspace.value) return
  if (
    !window.confirm(
      '解绑场景后，这个空间将无法开始新的面试，直到重新选择场景。历史面试不受影响。继续？'
    )
  )
    return
  switching.value = true
  await bindScenario(workspace.value.id, null)
  switching.value = false
}

function editScenario(): void {
  if (!scenario.value) return
  emit('edit-scenario', scenario.value.id)
}

function startInterview(): void {
  if (!workspace.value || !readiness.value.canStart) return
  emit('start', workspace.value.id, workspace.value.name, scoringEnabled.value)
}
</script>

<template>
  <div class="page scroll-thin">
    <div class="inner">
      <div v-if="!workspace" class="fallback">
        <p>空间不存在或已被删除。</p>
        <button type="button" class="btn" @click="emit('back')">← 返回空间列表</button>
      </div>

      <template v-else>
        <header class="head">
          <button type="button" class="back" @click="emit('back')">← 返回</button>
          <div class="head__main">
            <h1>{{ workspace.name }}</h1>
            <span class="head__meta">{{ statusText }}</span>
          </div>
        </header>

        <section class="card">
          <h2 class="card__title">概览</h2>
          <dl class="facts">
            <div class="fact">
              <dt>绑定场景</dt>
              <dd>
                <template v-if="scenario">{{ scenario.name }} v{{ scenario.version }}</template>
                <span v-else class="muted">未绑定</span>
              </dd>
            </div>
            <div class="fact">
              <dt>资料</dt>
              <dd>
                JD {{ docSummary.jd }} · 简历 {{ docSummary.resume }} · 问答 {{ docSummary.qa }}
                <span v-if="docSummary.pending" class="muted">
                  （{{ docSummary.pending }} 份解析中）
                </span>
                <span v-if="docSummary.failed" class="bad">
                  （{{ docSummary.failed }} 份解析失败）
                </span>
              </dd>
            </div>
            <div class="fact">
              <dt>最近一次面试</dt>
              <dd>
                <template v-if="recent">
                  {{ stateLabel(recent.state) }} ·
                  {{ recent.updatedAt.slice(0, 16).replace('T', ' ') }}
                </template>
                <span v-else class="muted">还没有面试记录</span>
              </dd>
            </div>
          </dl>
        </section>

        <section class="card">
          <h2 class="card__title">场景</h2>
          <div class="scene">
            <div class="scene__now">
              <template v-if="scenario">
                当前：<strong>{{ scenario.name }}</strong> v{{ scenario.version }}
              </template>
              <span v-else class="muted">当前未绑定场景</span>
            </div>
            <div class="scene__actions">
              <button
                type="button"
                class="btn"
                :disabled="switching || !scenarioOptions.length"
                @click="openPicker"
              >
                {{ scenario ? '切换场景' : '选择场景' }}
              </button>
              <button
                v-if="scenario"
                type="button"
                class="btn"
                :disabled="switching"
                @click="unbindScenario"
              >
                解绑
              </button>
              <button v-if="scenario" type="button" class="btn" @click="editScenario">
                编辑场景（影响全部空间）
              </button>
            </div>
          </div>
          <p v-if="!workspaceState.scenarios.length" class="empty-hint">
            还没有可用场景。场景决定面试的题数、时长与评分维度。
            <button type="button" class="link" @click="emit('back')">去场景列表创建</button>
          </p>
          <p v-else-if="scenario && !scenarioOptions.length" class="empty-hint">
            只有一个场景，没有其他可选。
          </p>
        </section>

        <section class="card">
          <h2 class="card__title">开始面试</h2>
          <p v-if="readiness.canStart" class="ready">准备就绪，可以开始。</p>
          <div v-else class="blockers">
            <p class="blockers__title">还不能开始，缺少：</p>
            <ul>
              <li v-for="m in readiness.missing" :key="m">{{ m }}</li>
            </ul>
          </div>
          <div class="start">
            <button
              type="button"
              class="btn btn--primary"
              :disabled="!readiness.canStart"
              @click="startInterview"
            >
              开始面试
            </button>
            <span class="start__hint">{{ preset === 'quick' ? '快速 8 题' : '标准 15 题' }}</span>
          </div>
        </section>

        <DocumentArea :workspace-id="workspace.id" @changed="refresh" />

        <section class="card">
          <h2 class="card__title">历史</h2>
          <div class="links">
            <button type="button" class="link" @click="emit('open-records', workspace.id)">
              全部面试记录
            </button>
            <button
              v-if="recent && recent.hasReport"
              type="button"
              class="link"
              @click="emit('open-report', recent.id)"
            >
              查看最近一次报告
            </button>
          </div>
          <AsyncState
            v-if="workspaceState.read.phase === 'error'"
            :state="workspaceState.read"
            @retry="refresh"
          />
        </section>
      </template>
    </div>

    <ModalDialog
      v-if="pickerOpen"
      title="选择场景"
      confirm-label="切换"
      :confirm-disabled="!pendingScenarioId || switching"
      @confirm="applyScenario"
      @cancel="pickerOpen = false"
    >
      <p class="dialog__note">
        切换场景只影响之后新建的面试；历史面试保留创建时的场景快照，不会跟着变。
      </p>
      <label class="field">
        <span class="field__label">目标场景</span>
        <select v-model="pendingScenarioId">
          <option v-for="o in scenarioOptions" :key="o.id" :value="o.id">{{ o.label }}</option>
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
  max-width: 880px;
  margin: 0 auto;
  padding: 24px 40px 56px;
}
.head {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 20px;
}
.back {
  align-self: flex-start;
  font-size: 12px;
  color: var(--text-3);
  background: transparent;
}
.head__main {
  display: flex;
  align-items: baseline;
  gap: 12px;
}
h1 {
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.02em;
  margin: 0;
}
.head__meta {
  font-size: 12px;
  color: var(--text-3);
}
.card {
  padding: 18px 20px;
  border-radius: var(--r-card);
  background: var(--chip);
  margin-bottom: 12px;
}
.card__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-2);
  margin: 0 0 14px;
}
.facts {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
}
.fact {
  display: grid;
  grid-template-columns: 120px 1fr;
  gap: 10px;
  align-items: baseline;
}
.fact dt {
  font-size: 12px;
  color: var(--text-3);
}
.fact dd {
  margin: 0;
  font-size: 13px;
  color: var(--text-1);
}
.muted {
  color: var(--text-4);
}
.bad {
  color: var(--danger);
}
.scene {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.scene__now {
  font-size: 13px;
  color: var(--text-1);
}
.scene__actions {
  display: flex;
  gap: 8px;
}
.empty-hint {
  font-size: 12px;
  color: var(--text-3);
  margin: 12px 0 0;
}
.link {
  background: transparent;
  color: var(--accent);
  font-size: 12px;
  padding: 0;
  text-decoration: underline;
}
.ready {
  font-size: 13px;
  color: var(--ok-text);
  margin: 0 0 14px;
}
.blockers {
  margin-bottom: 14px;
}
.blockers__title {
  font-size: 12px;
  color: var(--warn);
  margin: 0 0 6px;
}
.blockers ul {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--text-3);
}
.start {
  display: flex;
  align-items: center;
  gap: 12px;
}
.start__hint {
  font-size: 12px;
  color: var(--text-3);
}
.links {
  display: flex;
  gap: 16px;
  margin-bottom: 8px;
}
.dialog__note {
  font-size: 12px;
  color: var(--text-3);
  margin: 0 0 12px;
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
select {
  padding: 8px 10px;
  border-radius: var(--r-chip);
  background: var(--chip-input);
  color: var(--text-1);
  font-size: 13px;
}
.fallback {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 60px 0;
  color: var(--text-3);
  font-size: 13px;
}
</style>
