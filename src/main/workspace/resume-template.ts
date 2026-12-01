export interface ResumeTemplate {
  name?: string
  experience?: string
  education?: string
  projects?: string
  skills?: string
}

const TEMPLATE_SECTIONS: { key: keyof ResumeTemplate; heading: string }[] = [
  { key: 'experience', heading: '个人经历' },
  { key: 'education', heading: '教育背景' },
  { key: 'projects', heading: '项目经历' },
  { key: 'skills', heading: '技能' }
]

function clean(value: string | undefined): string {
  return (value ?? '').trim()
}

export function hasTemplateContent(template: ResumeTemplate): boolean {
  return TEMPLATE_SECTIONS.some(({ key }) => clean(template[key] as string | undefined).length > 0)
}

export function renderResumeMarkdown(template: ResumeTemplate): string {
  const title = clean(template.name) || '候选人'
  const lines: string[] = [`# ${title}`]
  for (const { key, heading } of TEMPLATE_SECTIONS) {
    const body = clean(template[key] as string | undefined)
    if (!body) continue
    lines.push('', `## ${heading}`, '', body)
  }
  return lines.join('\n')
}
