<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import WorkspacesPage from '../pages/WorkspacesPage.vue'
import WorkspaceDetailPage from '../pages/WorkspaceDetailPage.vue'
import InterviewPage from '../pages/InterviewPage.vue'
import ReportPage from '../pages/ReportPage.vue'
import SessionRecordsPage from '../pages/SessionRecordsPage.vue'
import SettingsPage from '../pages/SettingsPage.vue'
import ErrorBoundary from './ErrorBoundary.vue'
import ScenarioEditDialog from '../components/workspace/ScenarioEditDialog.vue'
import {
  view,
  openWorkspace,
  openWorkspaces,
  openRecords,
  openReport,
  openInterview,
  endInterview,
  openWorkspaceId,
  reportSessionId,
  activeSessionId,
  activeSessionTitle,
  activeSessionScoring
} from '../router'
import { workspaceById, workspaceState, loadScenarios, loadWorkspaces } from '../stores/workspaces'
import { settings } from '../stores/settings'
import type { Phase } from '../types'

const emit = defineEmits<{
  (e: 'progress', p: { phase: Phase; idx: number; total: number; elapsed: string }): void
}>()

const PAGES = {
  workspaces: WorkspacesPage,
  workspace: WorkspaceDetailPage,
  interview: InterviewPage,
  report: ReportPage,
  records: SessionRecordsPage,
  settings: SettingsPage
} as const

const current = computed(() => PAGES[view.value] ?? WorkspacesPage)

const pageProps = computed<Record<string, unknown>>(() => {
  if (view.value === 'workspace' && openWorkspaceId.value) {
    return { workspaceId: openWorkspaceId.value }
  }
  if (view.value === 'interview' && workspaceById(openWorkspaceId.value)) {
    const workspace = workspaceById(openWorkspaceId.value)
    return {
      workspaceId: openWorkspaceId.value,
      workspaceName: activeSessionTitle.value,
      scenarioId: workspace?.scenarioId ?? null,
      scoringEnabled: activeSessionScoring.value,
      preset: settings.general.preset
    }
  }
  if (view.value === 'report' && reportSessionId.value) {
    return { sessionId: reportSessionId.value }
  }
  return {}
})

const pageKey = computed(() => {
  if (view.value === 'workspace') return `workspace-${openWorkspaceId.value ?? 'none'}`
  if (view.value === 'interview') return `interview-${activeSessionId.value ?? 'none'}`
  return view.value
})

const boundary = ref<InstanceType<typeof ErrorBoundary> | null>(null)

watch(view, () => {
  boundary.value?.clear()
})

function onBoundaryReset(): void {
  boundary.value?.clear()
  openWorkspaces()
}

function onStart(workspaceId: string, name: string, scoringEnabled: boolean): void {
  openInterview(workspaceId, name, scoringEnabled)
}

function onFinishInterview(): void {
  endInterview()
}

function onInterviewFinished(sessionId: string): void {
  openReport(sessionId)
}

function onInterviewClosed(): void {
  endInterview()
}

function onOpenRecords(workspaceId: string): void {
  openRecords(workspaceId)
}

function onRestart(): void {
  openWorkspaces()
}

const editingScenarioId = ref<string | null>(null)
const editingScenario = computed(
  () => workspaceState.scenarios.find((s) => s.id === editingScenarioId.value) ?? null
)
const scenarioSaving = ref(false)
const scenarioError = ref<string | null>(null)

function onEditScenario(scenarioId: string): void {
  scenarioError.value = null
  editingScenarioId.value = scenarioId
}

async function saveScenario(payload: {
  name: string
  version: string
  config: Record<string, unknown>
}): Promise<void> {
  const id = editingScenarioId.value
  if (!id || scenarioSaving.value) return
  scenarioSaving.value = true
  const res = await window.api.scenarioSave({ id, ...payload })
  scenarioSaving.value = false
  if (!res.ok) {
    scenarioError.value = res.message
    return
  }
  editingScenarioId.value = null
  await loadScenarios()
  await loadWorkspaces()
}
</script>

<template>
  <main class="main">
    <ErrorBoundary ref="boundary" @reset="onBoundaryReset">
      <component
        :is="current"
        :key="`${pageKey}-${boundary?.retryToken ?? 0}`"
        v-bind="pageProps"
        @open="openWorkspace"
        @back="openWorkspaces"
        @start="onStart"
        @open-records="onOpenRecords"
        @restart="onRestart"
        @edit-scenario="onEditScenario"
        @open-report="openReport"
        @close="onFinishInterview"
        @finished="onInterviewFinished"
        @closed="onInterviewClosed"
        @progress="emit('progress', $event)"
      />
    </ErrorBoundary>

    <ScenarioEditDialog
      v-if="editingScenario"
      :scenario="editingScenario"
      :submitting="scenarioSaving"
      :error="scenarioError"
      @save="saveScenario"
      @cancel="editingScenarioId = null"
    />
  </main>
</template>

<style scoped>
.main {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
</style>
