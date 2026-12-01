import { reactive, computed } from 'vue'
import type { DocKind, DocumentMeta, ProfileSummary } from '../../../shared/engine'

export const state = reactive({
  profiles: [] as ProfileSummary[],
  documents: [] as DocumentMeta[],
  activeProfileId: null as string | null,
  loading: false,
  error: null as string | null
})

export const activeProfile = computed(
  () => state.profiles.find((p) => p.id === state.activeProfileId) ?? null
)

export const totals = computed(() => ({
  docs: state.documents.length,
  chunks: state.documents.reduce((s, d) => s + d.chunkCount, 0),
  ready: state.documents.filter((d) => d.status === 'ready').length,
  failed: state.documents.filter((d) => d.status === 'failed').length
}))

function fail(message: string): void {
  state.error = message
  state.loading = false
}

export async function loadProfiles(): Promise<void> {
  state.loading = true
  state.error = null
  try {
    const res = await window.api.profileList()
    if (!res.ok) {
      fail(res.message)
      return
    }
    state.profiles = res.data
    const stillThere = state.profiles.some((p) => p.id === state.activeProfileId)
    if (!stillThere) {
      state.activeProfileId = state.profiles[0]?.id ?? null
    }
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err))
    return
  }
  state.loading = false

  if (state.activeProfileId) await loadDocuments(state.activeProfileId)
}

export async function loadDocuments(profileId: string): Promise<void> {
  state.loading = true
  state.error = null
  try {
    const res = await window.api.docList(profileId)
    if (!res.ok) {
      fail(res.message)
      return
    }
    state.documents = res.data
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err))
    return
  }
  state.loading = false
}

export async function selectProfile(profileId: string): Promise<void> {
  state.activeProfileId = profileId
  await loadDocuments(profileId)
}

export async function createProfile(name: string, targetRole?: string): Promise<boolean> {
  const res = await window.api.profileCreate({ name, targetRole })
  if (!res.ok) {
    state.error = res.message
    return false
  }
  await loadProfiles()
  state.activeProfileId = res.data.id
  await loadDocuments(res.data.id)
  return true
}

export async function deleteDocument(documentId: string): Promise<boolean> {
  const res = await window.api.docDelete(documentId)
  if (!res.ok) {
    state.error = res.message
    return false
  }
  if (state.activeProfileId) await loadDocuments(state.activeProfileId)
  return true
}

export async function ingestFolder(
  kind: DocKind,
  path: string
): Promise<{ ok: boolean; message?: string; imported: number; failed: number }> {
  if (!state.activeProfileId) return { ok: false, message: '未选择档案', imported: 0, failed: 0 }

  const res = await window.api.docIngestFolder({
    profileId: state.activeProfileId,
    kind,
    path
  })
  await loadDocuments(state.activeProfileId)

  if (!res.ok) return { ok: false, message: res.message, imported: 0, failed: 0 }
  return { ok: true, imported: res.data.imported.length, failed: res.data.failed.length }
}

export async function ingestDocuments(
  kind: DocKind,
  paths: string[]
): Promise<{ ok: boolean; message?: string }> {
  if (!state.activeProfileId) return { ok: false, message: '未选择档案' }

  const res = await window.api.docIngest({ profileId: state.activeProfileId, kind, paths })
  await loadDocuments(state.activeProfileId)

  return res.ok ? { ok: true } : { ok: false, message: res.message }
}
