import { reactive, watch } from 'vue'
import { DEFAULT_SETTINGS, type AppSettings } from '../types'

/**
 * 前端本地设置仓库。
 *
 * 现在只用 localStorage 持久化，让界面能独立跑起来。
 * 接后端时把这四个函数换成 IPC 即可（docs/03 的 settings:get / settings:set），
 * 组件一行不用改。
 */
const STORAGE_KEY = 'mirrora.settings.v1'

function load(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return structuredClone(DEFAULT_SETTINGS)
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    // 逐组浅合并，避免后端加字段后旧存档缺键报错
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

/** 有没有未保存的改动（用于底部栏提示与"还原"按钮） */
export const dirty = reactive({ value: false })

let snapshot = JSON.stringify(settings)

export function isDirty(): boolean {
  return JSON.stringify(settings) !== snapshot
}

export function resetDirty(): void {
  snapshot = JSON.stringify(settings)
  dirty.value = false
}

/** 官方建议：设置项改动后 400ms 落盘，避免拖滑块时疯狂写 */
let timer: number | null = null
watch(
  () => settings,
  () => {
    dirty.value = JSON.stringify(settings) !== snapshot
    if (timer) window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      // apiKey 不落 localStorage（明文风险），只在内存里活到本次会话结束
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
