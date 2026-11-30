/**
 * 会话视图 —— 由 profiles 派生的只读视图。
 *
 * 为什么这个文件还在，而不是让页面直接用 profiles：
 *   「会话」是界面叫法（一次面试准备），「档案」是引擎叫法（profiles 表）。
 *   两者在当前产品阶段是 1:1：一个档案 = 一份 JD + 若干简历 + 若干问答。
 *
 *   docs/02 的 sessions 表是「跑过几场」的实例表（1 档案 ── n 会话），
 *   与这里的「准备上下文」不是同一个东西 —— 真正的 sessions 数据
 *   要等面试编排（T15）落地。到那时这里会变成 profiles × sessions 的联接。
 *
 * 职责：把 ProfileSummary 映射成界面需要的形状。
 * 不持有任何状态 —— 状态全部来自 stores/documents.ts。
 *
 * ⚠️ 不要在这里加 localStorage 或本地可变状态。
 *    之前那版是本地 seed + 持久化，与引擎里的真数据双份维护，
 *    删一个档案后下次启动又冒出来。
 */
import { computed } from 'vue'
import type { InterviewSession, Preset, SessionStatus, UploadKind } from '../types'
import { state, activeProfile, loadProfiles, createProfile, selectProfile } from './documents'

/**
 * profile → 界面会话。
 *
 * 资料齐全度：hasJd && resumeCount > 0 才算 ready，
 * 与 docs/01 §F1「资料齐全度（三件套各自有没有）」一致。
 */
function toSession(p: (typeof state.profiles)[number]): InterviewSession {
  const ready = p.hasJd && p.resumeCount > 0
  return {
    id: p.id,
    name: p.name,
    role: p.targetRole ?? '',
    createdAt: Date.parse(p.createdAt) || Date.now(),
    updatedAt: Date.parse(p.updatedAt) || Date.now(),
    // 面试预设、最高分、场次属于 sessions / reports 表，T14–T15 之后才有数据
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

/** 所有会话（= 所有档案）。 */
export const sessions = computed<InterviewSession[]>(() => state.profiles.map(toSession))

/** 当前选中的会话（= 当前档案）。 */
export const activeSession = computed<InterviewSession | null>(() =>
  activeProfile.value ? toSession(activeProfile.value) : null
)

/** 当前会话 id。保持既有调用点（activeId.value）不变。 */
export const activeId = computed<string | null>(() => state.activeProfileId)

/* ---------------- 动作 ---------------- */

/** 选中会话。会触发该档案的文档加载。 */
export function selectSession(id: string): void {
  void selectProfile(id)
}

/** 新建会话 = 新建档案。成功返回新会话，失败返回 null。 */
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

/**
 * 更新会话。
 *
 * 只有 name / role 能落库（对应 profile 的 name / targetRole）。
 * docs / status / preset / runs 是派生值或属于 sessions 表，
 * 传进来会被忽略 —— 这样旧调用点不会报错，也不用改。
 */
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

/** 删除会话 = 删除档案（级联删除其文档、切片、题库）。 */
export async function removeSession(id: string): Promise<void> {
  const res = await window.api.profileDelete(id)
  if (!res.ok) {
    state.error = res.message
    return
  }
  await loadProfiles()
}

/**
 * 资料计数刷新。
 *
 * 保留这个名字是为了兼容 SetupWizard 里"上传后手动 +1"的旧写法。
 * 现在它只是重新拉一次 profile.list —— 计数始终以引擎为准，
 * 前端不再自己维护数字（那样必然会漂移）。
 *
 * @deprecated 上传完成后直接 await loadProfiles() 即可。
 */
export function bumpDoc(id: string, kind: UploadKind, delta: number): void {
  // 保留签名以兼容既有调用点；参数本身不再被使用（计数以引擎为准）
  void id
  void kind
  void delta
  void loadProfiles()
}
