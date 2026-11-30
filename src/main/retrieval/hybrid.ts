/**
 * RRF 融合 —— 纯函数，不进 Python。
 *
 * 为什么融合在 Node 而不在 Python（docs/03 §4.4 原话）：
 *   「融合要跟向量层对接，未来向量可能走云 API，放 Node 更灵活」
 *
 * 为什么用 RRF 而不是加权分：
 *   docs/05 §4：「只融合名次不融合原始分，避免 BM25 的十几分和余弦的 0.8 打架」
 */
import type { RetrievedChunk } from '../../shared/engine'

/** RRF 常数。60 是原论文（Cormack et al. 2009）的经验值，docs/05 §4 也钉死为 60 */
export const RRF_K = 60

/**
 * 融合多路检索结果。
 *
 * 同一 chunk 出现在多路时，分数累加 —— 这正是 RRF 的设计意图：
 * 「两路都召回」比「一路排第一」更可信。
 *
 * @param lists 每路的检索结果（已按分数降序，rank 从 1 开始）
 * @param k     RRF 常数，默认 60
 */
export function fuse(lists: RetrievedChunk[][], k: number = RRF_K): RetrievedChunk[] {
  const scoreById = new Map<string, number>()
  const chunkById = new Map<string, RetrievedChunk>()

  for (const list of lists) {
    for (let i = 0; i < list.length; i++) {
      const c = list[i]
      // rank 从 1 开始；用下标 +1 更稳（防止外部传入的 rank 不可信）
      const rank = i + 1
      scoreById.set(c.chunkId, (scoreById.get(c.chunkId) ?? 0) + 1 / (k + rank))
      if (!chunkById.has(c.chunkId)) chunkById.set(c.chunkId, c)
    }
  }

  // 确定性排序：分数降序，同分按 chunkId 升序
  // （与 Python 侧 bm25_rank 的排序键一致，保证端到端可复现）
  return [...scoreById.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([id, score]) => {
      const c = chunkById.get(id)!
      return { ...c, score }
    })
    .map((c, i) => ({ ...c, rank: i + 1 }))
}

/**
 * 按 chunkId 去重，保留分数最高的那条。
 *
 * 为什么需要：同一 chunk 可能被多路召回（bm25 + vector），
 * fuse 之后分数会累加但 chunk 只会出现一次；不过如果上层
 * 直接把两路拼在一起（不做 fuse），就会重复。
 *
 * 参考 reflective_rag 的反面教材：它的 76 条切片里 71 条内容完全相同，
 * 命中后占满 topK 名额。去重是防线之一。
 */
export function dedupeByChunkId(chunks: RetrievedChunk[]): RetrievedChunk[] {
  const best = new Map<string, RetrievedChunk>()
  for (const c of [...chunks].sort((a, b) => b.score - a.score)) {
    if (!best.has(c.chunkId)) best.set(c.chunkId, c)
  }
  return [...best.values()].sort((a, b) => b.score - a.score)
}
