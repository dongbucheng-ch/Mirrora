import { computed } from 'vue'
import type { InterviewSession, Preset, SessionStatus, UploadKind } from '../types'
import { state, activeProfile, loadProfiles, createProfile, selectProfile } from './documents'

export function toSession(p: (typeof state.profiles)[number]): InterviewSession {
  const ready = p.hasJd && p.resumeCount > 0
  return {
    id: p.id,
    name: p.name,
    role: p.targetRole ?? '',
    createdAt: Date.parse(p.createdAt) || Date.now(),
    updatedAt: Date.parse(p.updatedAt) || Date.now(),
    preset: 'quick' as Preset,
    status: (ready ? 'ready' : 'draft') as SessionStatus,
    docs: {
      jd: p.hasJd ? 1 : 0,
      resume: p.resumeCount,
      extra: p.qaCount
    },
    lastScore: undefined,
    runs: 0
  }
}

export const sessions = computed<InterviewSession[]>(() => state.profiles.map(toSession))

export const activeSession = computed<InterviewSession | null>(() =>
  activeProfile.value ? toSession(activeProfile.value) : null
)

export const activeId = computed<string | null>(() => state.activeProfileId)

export function selectSession(id: string): void {
  void selectProfile(id)
}

export async function createSession(input: {
  name: string
  role: string
  preset: Preset
}): Promise<InterviewSession | null> {
  const ok = await createProfile(input.name, input.role || undefined)
  if (!ok) return null
  await loadProfiles()
  const created = activeProfile.value
  return created ? toSession(created) : null
}

export async function updateSession(id: string, patch: Partial<InterviewSession>): Promise<void> {
  const res = await window.api.profileUpdate({
    id,
    name: patch.name,
    targetRole: patch.role
  })
  if (!res.ok) {
    state.error = res.message
    return
  }
  await loadProfiles()
}

export async function removeSession(id: string): Promise<void> {
  const res = await window.api.profileDelete(id)
  if (!res.ok) {
    state.error = res.message
    return
  }
  await loadProfiles()
}

export function bumpDoc(id: string, kind: UploadKind, delta: number): void {
  void id
  void kind
  void delta
  void loadProfiles()
}
