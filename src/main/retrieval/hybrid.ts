import type { RetrievedChunk } from '../../shared/engine'

export const RRF_K = 60

export function fuse(lists: RetrievedChunk[][], k: number = RRF_K): RetrievedChunk[] {
  const scoreById = new Map<string, number>()
  const chunkById = new Map<string, RetrievedChunk>()

  for (const list of lists) {
    for (let i = 0; i < list.length; i++) {
      const c = list[i]
      const rank = i + 1
      scoreById.set(c.chunkId, (scoreById.get(c.chunkId) ?? 0) + 1 / (k + rank))
      if (!chunkById.has(c.chunkId)) chunkById.set(c.chunkId, c)
    }
  }

  return [...scoreById.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([id, score]) => {
      const c = chunkById.get(id)!
      return { ...c, score }
    })
    .map((c, i) => ({ ...c, rank: i + 1 }))
}

export function dedupeByChunkId(chunks: RetrievedChunk[]): RetrievedChunk[] {
  const best = new Map<string, RetrievedChunk>()
  for (const c of [...chunks].sort((a, b) => b.score - a.score)) {
    if (!best.has(c.chunkId)) best.set(c.chunkId, c)
  }
  return [...best.values()].sort((a, b) => b.score - a.score)
}
