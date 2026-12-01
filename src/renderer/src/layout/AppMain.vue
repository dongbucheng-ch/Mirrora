<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import WorkspacesPage from '../pages/WorkspacesPage.vue'
import WorkspaceDetailPage from '../pages/WorkspaceDetailPage.vue'
import RagPage from '../pages/RagPage.vue'
import InterviewPage from '../pages/InterviewPage.vue'
import ReportPage from '../pages/ReportPage.vue'
import SessionRecordsPage from '../pages/SessionRecordsPage.vue'
import SettingsPage from '../pages/SettingsPage.vue'
import ErrorBoundary from './ErrorBoundary.vue'
import {
  view,
  openWorkspace,
  openWorkspaces,
  openRecords,
  openDocuments,
  openReport,
  openInterview,
  endInterview,
  openWorkspaceId,
  reportSessionId,
  activeSessionId,
  activeSessionTitle
} from '../router'
import { workspaceById } from '../stores/workspaces'
import { settings } from '../stores/settings'
import type { Phase } from '../types'

const emit = defineEmits<{
  (e: 'progress', p: { phase: Phase; idx: number; total: number; elapsed: string }): void
}>()

const PAGES = {
  workspaces: WorkspacesPage,
  workspace: WorkspaceDetailPage,
  documents: RagPage,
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
  if (view.value === 'documents' && openWorkspaceId.value) {
    return { workspaceId: openWorkspaceId.value }
  }
  if (view.value === 'interview' && workspaceById(openWorkspaceId.value)) {
    return {
      workspaceId: openWorkspaceId.value,
      workspaceName: activeSessionTitle.value,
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
  if (view.value === 'documents') return `documents-${openWorkspaceId.value ?? 'none'}`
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

function onStart(workspaceId: string, name: string): void {
  openInterview(workspaceId, name)
}

function onFinishInterview(): void {
  endInterview()
}

function onOpenRecords(workspaceId: string): void {
  openRecords(workspaceId)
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
        @open-documents="openDocuments"
        @open-report="openReport"
        @close="onFinishInterview"
        @progress="emit('progress', $event)"
      />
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
</style>
