export type ThinkingLevel = 'disabled' | 'low' | 'high' | 'max'

export interface LlmPatch {
  baseUrl: string
  modelChat: string
  modelScore: string
  thinkingChat: ThinkingLevel
  thinkingScore: ThinkingLevel
  apiKey?: string
}

export interface LlmFormValues {
  baseUrl: string
  modelChat: string
  modelScore: string
  thinkingChat: ThinkingLevel
  thinkingScore: ThinkingLevel
}

export function buildLlmPatch(values: LlmFormValues, newApiKey: string): LlmPatch {
  const patch: LlmPatch = {
    baseUrl: values.baseUrl,
    modelChat: values.modelChat,
    modelScore: values.modelScore,
    thinkingChat: values.thinkingChat,
    thinkingScore: values.thinkingScore
  }
  const trimmed = newApiKey.trim()
  if (trimmed) patch.apiKey = trimmed
  return patch
}

export function isLlmFormComplete(values: LlmFormValues): boolean {
  return values.baseUrl.trim().length > 0 && values.modelChat.trim().length > 0
}
