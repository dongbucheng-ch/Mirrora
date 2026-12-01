import { call } from '../engine/client'
import { dbPath } from '../engine/paths'
import type { DocKind, RetrievedChunk } from '../../shared/engine'
import { fuse } from './hybrid'

export const DEFAULT_TOP_K = 6

export async function vectorRank(
  query: string,
  workspaceId: string,
  topK: number
): Promise<RetrievedChunk[]> {
  void query
  void workspaceId
  void topK
  return []
}

export async function search(args: {
  workspaceId: string
  query: string
  kinds?: DocKind[]
  topK?: number
}): Promise<RetrievedChunk[]> {
  const topK = args.topK ?? DEFAULT_TOP_K

  const [bm, vec] = await Promise.all([
    call('retrieval.search', {
      dbPath: dbPath(),
      workspaceId: args.workspaceId,
      query: args.query,
      kinds: args.kinds,
      topK
    }).then((r) => r.chunks),
    vectorRank(args.query, args.workspaceId, topK)
  ])

  const lists = [bm, vec].filter((l) => l.length > 0)
  if (lists.length === 0) return []
  if (lists.length === 1) return lists[0].slice(0, topK)

  return fuse(lists).slice(0, topK)
}
