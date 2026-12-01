export interface LegacyBadge {
  label: string
  description: string
}

const LEGACY_STATE_LABELS: Record<string, string> = {
  aborted: '历史状态：已中止'
}

export function legacyStateBadge(state: string): LegacyBadge | null {
  const label = LEGACY_STATE_LABELS[state]
  if (!label) return null
  return {
    label,
    description: '该会话来自旧版本，状态按原样显示，不可继续作答。'
  }
}

export function isReadOnlySession(session: { legacy?: boolean }): boolean {
  return session.legacy === true
}

export function legacyScoreLabel(model: string): string {
  return model === 'legacy' ? '历史评分模型（只读）' : ''
}

export function unattachedDocumentLabel(unattached?: boolean): string {
  return unattached ? '未归属工作区' : ''
}
