/**
 * 证据校验的 Node 封装。
 *
 * 全部逻辑在 Python 的 scoring/evidence.py —— 为什么放那边：
 *   docs/05 §7「它要跟分词、归一化、切片共用同一套文本处理，
 *   放一起只有一份实现、一份测试」。
 *
 * 这里只补一层：转发调用，类型从 shared/engine.ts 来（单一真相）。
 */
import { call } from '../engine/client'
import type {
  DimensionScore,
  ValidatedDimension,
  Evidence,
  Dimension,
  EvidenceSource
} from '../../shared/engine'

export type { DimensionScore, ValidatedDimension, Evidence, Dimension, EvidenceSource }

export interface ValidateResult {
  dimensions: ValidatedDimension[]
  dropped: { quote: string; reason: string }[]
  /** accuracy 与 structure 都无效 → 整题 scoring_failed */
  turnFailed: boolean
}

/**
 * Python 侧写入作废维度的 comment，与 evidence.py 的 INVALID_COMMENT 一致。
 * 渲染层判断"这个维度是否被作废"时应该用 invalid 标记而不是比字符串，
 * 这个常量只用于测试与展示。
 */
export const INVALID_COMMENT = '证据校验未通过，本题该维度不计分'

export async function validate(args: {
  answer: string
  dimensions: DimensionScore[]
  baseChunks?: { id: string; text: string }[]
  qaAnswer?: string | null
}): Promise<ValidateResult> {
  // 注意：evidence.validate 是唯一不需要 dbPath 的方法 ——
  // 它是纯函数，不碰数据库（见 backend/app/scoring/evidence.py）。
  return call('evidence.validate', {
    answer: args.answer,
    dimensions: args.dimensions,
    baseChunks: args.baseChunks,
    qaAnswer: args.qaAnswer ?? null
  })
}
