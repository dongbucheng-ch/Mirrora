/**
 * 检索入口 —— Node 侧的 search()。
 *
 * docs/03 §4.4 的契约：
 *   const bm = await call('retrieval.search', ...);
 *   const vec = await vectorRank(...);   // v1 返回 []
 *   return fuse([bm.chunks, vec]).slice(0, topK);
 *
 * v1 里 vectorRank 恒返回空数组，所以 fuse 的结果等于 bm 的结果。
 * 但保留这一步是因为：接向量时只改 vectorRank，search 本身不动 ——
 * 这是「让未来可逆」的设计（docs/09 §4 的思路）。
 */
import { call } from '../engine/client'
import { dbPath } from '../engine/paths'
import type { DocKind, RetrievedChunk } from '../../shared/engine'
import { fuse } from './hybrid'

/** docs/03 §4.4：默认 topK=6 */
export const DEFAULT_TOP_K = 6

/**
 * 向量召回。v1 恒返回空 —— 向量层是 v1.1 的事（docs/05 §4）。
 *
 * 接向量时改这里：从 Ollama / 云 API 拿 embedding，查向量库，返回同结构。
 * 唯一约束：rank 必须从 1 开始且连续（fuse 依赖它）。
 */
export async function vectorRank(
  query: string,
  profileId: string,
  topK: number
): Promise<RetrievedChunk[]> {
  // v1 不实现。参数保留是为了接向量时不用改 search() 的调用形状。
  void query
  void profileId
  void topK
  return []
}

export async function search(args: {
  profileId: string
  query: string
  kinds?: DocKind[]
  topK?: number
}): Promise<RetrievedChunk[]> {
  const topK = args.topK ?? DEFAULT_TOP_K

  // 两路并行 —— 向量路将来是网络调用，串行会叠加延迟
  const [bm, vec] = await Promise.all([
    call('retrieval.search', {
      dbPath: dbPath(),
      profileId: args.profileId,
      query: args.query,
      kinds: args.kinds,
      topK
    }).then((r) => r.chunks),
    vectorRank(args.query, args.profileId, topK)
  ])

  const lists = [bm, vec].filter((l) => l.length > 0)
  if (lists.length === 0) return []
  if (lists.length === 1) return lists[0].slice(0, topK)

  return fuse(lists).slice(0, topK)
}
