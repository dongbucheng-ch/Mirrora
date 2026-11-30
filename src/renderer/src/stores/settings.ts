import { reactive, watch } from 'vue'
import { DEFAULT_SETTINGS, type AppSettings } from '../types'

const STORAGE_KEY = 'mirrora.settings.v1'

function load(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return structuredClone(DEFAULT_SETTINGS)
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    return {
      model: { ...DEFAULT_SETTINGS.model, ...parsed.model, apiKey: '' },
      proxy: { ...DEFAULT_SETTINGS.proxy, ...parsed.proxy },
      general: { ...DEFAULT_SETTINGS.general, ...parsed.general },
      shortcuts: parsed.shortcuts?.length
        ? parsed.shortcuts
        : structuredClone(DEFAULT_SETTINGS.shortcuts)
    }
  } catch {
    return structuredClone(DEFAULT_SETTINGS)
  }
}

export const settings = reactive<AppSettings>(load())

export const dirty = reactive({ value: false })

let snapshot = JSON.stringify(settings)

export function isDirty(): boolean {
  return JSON.stringify(settings) !== snapshot
}

export function resetDirty(): void {
  snapshot = JSON.stringify(settings)
  dirty.value = false
}

let timer: number | null = null
watch(
  () => settings,
  () => {
    dirty.value = JSON.stringify(settings) !== snapshot
    if (timer) window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      const safe = structuredClone({ ...settings, model: { ...settings.model, apiKey: '' } })
      localStorage.setItem(STORAGE_KEY, JSON.stringify(safe))
    }, 400)
  },
  { deep: true }
)

export function revertAll(): void {
  const saved = load()
  Object.assign(settings.model, saved.model)
  Object.assign(settings.proxy, saved.proxy)
  Object.assign(settings.general, saved.general)
  settings.shortcuts = saved.shortcuts
  resetDirty()
}

export function markSaved(): void {
  resetDirty()
}
