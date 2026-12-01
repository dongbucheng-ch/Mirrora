import type { DocumentMeta } from '../../shared/engine'

export interface StartBlocker {
  code: 'NO_JD' | 'NO_RESUME' | 'BAD_STATE' | 'PARSE_FAILED'
  message: string
}

export function checkDocumentsReady(documents: DocumentMeta[]): StartBlocker | null {
  const jd = documents.filter((d) => d.kind === 'jd')
  const resume = documents.filter((d) => d.kind === 'resume')
  if (jd.length === 0) return { code: 'NO_JD', message: '还没有导入 JD，无法开始面试' }
  if (resume.length === 0) {
    return { code: 'NO_RESUME', message: '还没有导入简历，无法开始面试' }
  }

  const unfinished = documents.filter((d) => d.status !== 'ready' && d.status !== 'failed')
  if (unfinished.length > 0) {
    return {
      code: 'BAD_STATE',
      message: `还有 ${unfinished.length} 份资料正在解析，请稍候`
    }
  }

  const failed = documents.filter((d) => d.status === 'failed')
  if (failed.length > 0) {
    return { code: 'PARSE_FAILED', message: `${failed.length} 份资料解析失败，请先重新导入` }
  }

  return null
}

export function checkScenarioBound(scenarioId: string | null): StartBlocker | null {
  if (scenarioId) return null
  return { code: 'BAD_STATE', message: '还没有绑定场景，无法开始面试' }
}

export function checkNoActiveSession(activeSessionId: string | null): StartBlocker | null {
  if (!activeSessionId) return null
  return {
    code: 'BAD_STATE',
    message: '还有一场面试没有结束，请先结束它再开始新的面试'
  }
}
