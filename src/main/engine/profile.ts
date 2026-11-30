import { call } from './client'
import { dbPath } from './paths'
import type { Profile, ProfileSummary } from '../../shared/engine'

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
  return res.profile
}
