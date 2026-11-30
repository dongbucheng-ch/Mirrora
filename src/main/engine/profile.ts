/**
 * 档案（profile）的引擎封装。
 *
 * 这一层很薄 —— 全部逻辑在 Python 的 store/handlers_profile.py。
 * Node 侧只负责：补 dbPath、类型转换。
 */
import { call } from './client'
import { dbPath } from './paths'

export interface Profile {
  id: string
  name: string
  targetRole: string | null
  createdAt: string
  updatedAt: string
}

export interface ProfileSummary extends Profile {
  hasJd: boolean
  resumeCount: number
  qaCount: number
}

/**
 * 档案列表。
 *
 * 注意引擎返回 { profiles: [...] }，这里剥壳成裸数组 ——
 * IPC 契约（docs/03 §2 的 'profile:list': res: ProfileSummary[]）要求裸数组。
 * 剥壳放在 engine 层而不是 ipc 层，是为了让所有调用方拿到同样的形状。
 */
export async function list(): Promise<ProfileSummary[]> {
  const res = await call('profile.list', { dbPath: dbPath() })
  return res.profiles
}

export async function save(input: {
  id?: string
  name: string
  targetRole?: string | null
}): Promise<Profile> {
  const res = await call('profile.save', {
    dbPath: dbPath(),
    profile: {
      id: input.id,
      name: input.name,
      targetRole: input.targetRole ?? null
    }
  })
  // 引擎返回 { profile: {...} }，剥成裸对象以符合 IPC 契约
  return res.profile
}
