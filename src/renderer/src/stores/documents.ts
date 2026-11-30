import { reactive, computed } from 'vue'
import type { DocKind } from '../types'

/** 与引擎 doc.list 返回的 DocumentMeta 一致 */
export interface DocumentMeta {
  id: string
  kind: DocKind
  filename: string
  mime: string | null
  bytes: number
  charCount: number
  chunkCount: number
  status: 'pending' | 'parsing' | 'chunking' | 'indexing' | 'ready' | 'failed'
  error: string | null
  createdAt: string
}

export interface ProfileSummary {
  id: string
  name: string
  targetRole: string | null
  createdAt: string
  updatedAt: string
  hasJd: boolean
  resumeCount: number
  qaCount: number
}

/**
 * 资料库状态 —— 从 Python 引擎读真数据。
 *
 * 为什么不用 localStorage：
 *   文档元信息（切片数、状态、错误）是引擎算出来的，前端存一份必然不一致。
 *   localStorage 只留给「当前选中哪个档案」这类纯 UI 状态。
 *
 * 加载失败时保持空数组 + 记录 error，不阻塞界面 ——
 * 引擎没起来时用户仍应能进设置页排查。
 */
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

/** 拉档案列表。首次启动时调用；没有档案则 activeProfileId 保持 null。 */
export async function loadProfiles(): Promise<void> {
  state.loading = true
  state.error = null
  try {
    const res = await window.api.profileList()
    if (!res.ok) {
      fail(res.message)
      return
    }
    // IPC 契约（docs/03 §2）规定 profile:list 返回裸数组 ProfileSummary[]，
    // 不是 { profiles: [...] } —— 引擎那层已经剥过壳了。
    state.profiles = res.data
    // 保持当前选中；若已失效则退回第一个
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

/** 拉某档案下的文档列表。 */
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

/** 切换档案并加载其文档。 */
export async function selectProfile(profileId: string): Promise<void> {
  state.activeProfileId = profileId
  await loadDocuments(profileId)
}

/** 新建档案并切过去。 */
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

/** 删除文档并刷新。 */
export async function deleteDocument(documentId: string): Promise<boolean> {
  const res = await window.api.docDelete(documentId)
  if (!res.ok) {
    state.error = res.message
    return false
  }
  if (state.activeProfileId) await loadDocuments(state.activeProfileId)
  return true
}

/**
 * 入库。Engine 的 doc.ingest 是同步长任务，这里 await 完再刷新。
 * 进度通过 onDocProgress 事件推给调用方（页面自己订阅）。
 */
export async function ingestDocuments(
  kind: DocKind,
  paths: string[]
): Promise<{ ok: boolean; message?: string }> {
  if (!state.activeProfileId) return { ok: false, message: '未选择档案' }

  const res = await window.api.docIngest({ profileId: state.activeProfileId, kind, paths })
  await loadDocuments(state.activeProfileId)

  return res.ok ? { ok: true } : { ok: false, message: res.message }
}
