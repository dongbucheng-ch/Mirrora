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
  turnFailed: boolean
}

export const INVALID_COMMENT = '证据校验未通过，本题该维度不计分'

export async function validate(args: {
  answer: string
  dimensions: DimensionScore[]
  baseChunks?: { id: string; text: string }[]
  qaAnswer?: string | null
}): Promise<ValidateResult> {
  return call('evidence.validate', {
    answer: args.answer,
    dimensions: args.dimensions,
    baseChunks: args.baseChunks,
    qaAnswer: args.qaAnswer ?? null
  })
}
