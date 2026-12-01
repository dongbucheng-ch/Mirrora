<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import WorkspacesPage from '../pages/WorkspacesPage.vue'
import ReportPage from '../pages/ReportPage.vue'
import SessionRecordsPage from '../pages/SessionRecordsPage.vue'
import SessionsPage from '../pages/SessionsPage.vue'
import InterviewPage from '../pages/InterviewPage.vue'
import RagPage from '../pages/RagPage.vue'
import SettingsPage from '../pages/SettingsPage.vue'
import SetupWizard from '../pages/SetupWizard.vue'
import ErrorBoundary from './ErrorBoundary.vue'
import {
  view,
  enterSession,
  startNew,
  openRag,
  openSettings,
  openSessions,
  reportSessionId,
  onWizardDone,
  cancelWizard,
  closeRag,
  openReport,
  openRecords
} from '../router'

function openWorkspaceSessions(workspaceId: string): void {
  selectWorkspace(workspaceId)
  void selectProfile(workspaceId)
  openRecords(workspaceId)
}
import { activeSession } from '../stores/sessions'
import { selectWorkspace } from '../stores/workspaces'
import { selectProfile } from '../stores/documents'
import type { Phase } from '../types'

const emit = defineEmits<{
  (e: 'progress', p: { phase: Phase; idx: number; total: number; elapsed: string }): void
}>()

const PAGES = {
  workspaces: WorkspacesPage,
  sessions: SessionsPage,
  interview: InterviewPage,
  report: ReportPage,
  records: SessionRecordsPage,
  rag: RagPage,
  settings: SettingsPage,
  setup: SetupWizard
} as const

const current = computed(() => PAGES[view.value as keyof typeof PAGES] ?? WorkspacesPage)

const pageProps = computed(() => {
  if (view.value === 'interview' && activeSession.value) {
    return { session: activeSession.value }
  }
  if (view.value === 'report' && reportSessionId.value) {
    return { sessionId: reportSessionId.value }
  }
  return {}
})

const pageKey = computed(() =>
  view.value === 'interview' ? `interview-${activeSession.value?.id ?? 'none'}` : view.value
)

const boundary = ref<InstanceType<typeof ErrorBoundary> | null>(null)

watch(view, () => {
  boundary.value?.clear()
})

function onBoundaryReset(): void {
  boundary.value?.clear()
  openSessions()
}
</script>

<template>
  <main class="main">
    <ErrorBoundary ref="boundary" @reset="onBoundaryReset">
      <component
        :is="current"
        v-if="!(view === 'interview' && !activeSession)"
        :key="`${pageKey}-${boundary?.retryToken ?? 0}`"
        v-bind="pageProps"
        @start="enterSession"
        @new="startNew"
        @open-rag="openRag"
        @open-settings="openSettings"
        @back="view === 'rag' ? closeRag() : openSessions()"
        @open="openWorkspaceSessions"
        @open-report="openReport"
        @start-new="startNew"
        @close="openSessions"
        @progress="emit('progress', $event)"
        @done="onWizardDone"
        @cancel="cancelWizard"
      />

      <div v-else class="fallback">
        <p>还没有选中的会话</p>
        <button class="btn btn--primary" @click="startNew">新建面试</button>
      </div>
    </ErrorBoundary>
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

.fallback {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  color: var(--text-2);
  font-size: 13px;
}
</style>
