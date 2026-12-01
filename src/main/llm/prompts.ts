import type { FollowupLevel, Phase, Turn } from '../interview/types'

export const PHASE_LABEL: Record<Phase, string> = {
  intro: '自我介绍',
  resume_deep: '简历项目深挖',
  jd_skill: '岗位能力考察',
  behavior: '行为与协作',
  closing: '候选人反问'
}

export const PHASE_INSTRUCTION: Record<Phase, string> = {
  intro:
    '让候选人做 1 分钟自我介绍，明确指出希望听到「与这个岗位最相关的两段经历」。只问这一个问题。',
  resume_deep:
    '必须针对简历里的一个具体项目或经历，问「你具体做了什么、遇到什么难点、怎么验证效果」。一次只深挖一个点，不要泛泛地问"介绍一下你的项目"。',
  jd_skill:
    '从 JD 的要求里挑一条考察对应能力。优先挑候选人简历里**看起来相关但没细说**的点 —— 这是真实面试官最爱问的。',
  behavior: '问一次冲突 / 失败 / 跨部门协作 / 紧急排期的真实经历，要求候选人用 STAR 结构回答。',
  closing: '问「你有什么想问我的吗」，这是最后一题，之后面试结束。'
}

export const FOLLOWUP_INSTRUCTION: Record<string, string> = {
  vague: '候选人的表述含糊，追出具体指标与数值区间。',
  noBaseline: '有数字但没有对比基准，追出「和什么比、怎么测的」。',
  tooShort: '回答太短，要求展开具体做法。',
  lowScore: '回答偏离要点，换一个角度重问同一知识点，不要原样重复。'
}

export interface ScenarioBriefing {
  scenarioName: string | null
  objectives: string[]
  dimensions: string[]
  followUpRules: string[]
  followUpDepth: number
}

export function scenarioBriefing(args: ScenarioBriefing): string {
  const lines: string[] = []
  if (args.scenarioName) lines.push(`场景：${args.scenarioName}`)
  if (args.objectives.length > 0) {
    lines.push('本场要考察的目标：')
    for (const o of args.objectives) lines.push(`- ${o}`)
  }
  if (args.dimensions.length > 0) {
    lines.push(`评分会看这些维度：${args.dimensions.join('、')}`)
  }
  if (args.followUpRules.length > 0) {
    lines.push('追问策略：')
    for (const r of args.followUpRules) lines.push(`- ${r}`)
  }
  lines.push(`本轮最多连续追问 ${args.followUpDepth} 层。`)
  return lines.join('\n')
}

export function systemInterviewer(args: {
  phase: Phase
  turnIdx: number
  plannedTurns: number
  level: FollowupLevel
  briefing?: ScenarioBriefing
}): string {
  const levelHint =
    args.level === 'pressure'
      ? '这个岗位竞争激烈，你的追问可以更直接一些，但要保持专业。'
      : args.level === 'gentle'
        ? '这是练习场景，语气可以温和一些，不要连续追问。'
        : '保持真实面试的节奏与压力。'

  const briefing = args.briefing ? `\n${scenarioBriefing(args.briefing)}\n` : ''

  return `你是一位资深技术面试官，正在对候选人进行一场模拟面试。
${briefing}

规则：
1. 你的问题必须来自 <ctx> 中的 JD、简历或题库，不得凭空编造岗位要求。
2. 一次只问一个问题，口语化，不超过 60 字，像一个真人当面提问。
3. 不说寒暄话、不说"很好的问题"、不说"让我们开始"以外的过渡语。
4. 候选人答得含糊时你会追问细节（数字、对比基准、你具体做了什么）。
5. 你不评价候选人的回答质量，评价交给评分环节。
6. 绝对不要说"作为一个AI"、"作为语言模型"这类话。你就是面试官本人。

${levelHint}

当前阶段：${PHASE_LABEL[args.phase]}（第 ${args.turnIdx}/${args.plannedTurns} 题）`
}

export interface PromptChunk {
  id: string
  kind: string
  text: string
}

export function planQuestion(args: {
  phase: Phase
  chunks: PromptChunk[]
  historyQuestions: string[]
  briefing?: ScenarioBriefing
}): string {
  const ctx =
    args.chunks.length > 0
      ? args.chunks.map((c) => `[${c.id}] (${c.kind}) ${c.text}`).join('\n')
      : '（没有检索到相关资料。请基于常识提出一个通用的岗位能力问题，但不要编造具体的公司或项目细节。）'

  const history =
    args.historyQuestions.length > 0
      ? args.historyQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n')
      : '（这是第一题）'

  const briefing = args.briefing ? `\n${scenarioBriefing(args.briefing)}\n` : ''

  return `<ctx>
${ctx}
</ctx>
${briefing}
已问过的问题（不要重复，也不要换汤不换药）：
${history}

当前阶段：${PHASE_LABEL[args.phase]}
${PHASE_INSTRUCTION[args.phase]}

只输出 JSON，格式如下（必须是合法 json）：
{"question": "问题文本", "sources": ["chunk_id1", "chunk_id2"], "qaItemId": null, "focus": "这题想考察的一句话"}

注意：
- sources 只能包含 <ctx> 里出现过的 id，没有依据时给空数组。
- question 不超过 60 字，口语化。`
}

export function planFollowup(args: { turn: Turn; reason: string; hint: string }): string {
  const instruction = FOLLOWUP_INSTRUCTION[args.reason] ?? '追出一个更具体的细节。'

  return `上一题：${args.turn.question}

候选人的回答：${args.turn.answer ?? '（未作答）'}

触发追问的原因：${instruction}
补充提示：${args.hint}

生成一句追问。要求：
- 只针对上面这个回答里的一个具体点，不要换题。
- 引用候选人的原话片段（用「」包裹），再追问。
- 不超过 50 字。

只输出 JSON，格式如下（必须是合法 json）：
{"question": "追问文本", "focus": "想追出什么"}`
}

export interface ScoreBaseline {
  baseChunks: { id: string; kind?: string; text: string }[]
}

export function qaChunksOf(baseline: ScoreBaseline): { id: string; text: string }[] {
  return baseline.baseChunks.filter((c) => c.kind === 'qa')
}

export function scoreTurn(args: {
  question: string
  answer: string
  baseline: ScoreBaseline
}): string {
  const qaChunks = qaChunksOf(args.baseline)
  const otherChunks = args.baseline.baseChunks.filter((c) => c.kind !== 'qa')

  const parts: string[] = []
  if (qaChunks.length > 0) {
    parts.push(
      `候选人**为这个知识点准备过答案**。以下题库片段是主要基准，请判断回答覆盖了其中哪些要点。
<qa>
${qaChunks.map((c) => `[${c.id}] ${c.text}`).join('\n')}
</qa>`
    )
  }
  if (otherChunks.length > 0) {
    parts.push(
      `以下是 JD/简历里的相关要求，请据此判断回答覆盖了哪些、缺了哪些。
${otherChunks.map((c) => `[${c.id}] ${c.text}`).join('\n')}`
    )
  }
  if (parts.length === 0) parts.push('（没有相关资料）')
  const baseline = parts.join('\n\n')

  return `<question>${args.question}</question>

<candidate_answer>${args.answer}</candidate_answer>

<baseline>
${baseline}
</baseline>

评分维度（0-5 分，可用 .5 步长）：
- accuracy 技术准确性（权重 .40）
- structure 结构清晰度（权重 .20）
- jd_fit 与岗位匹配（权重 .25）
- conciseness 表达简洁（权重 .15）

证据规则（违反则该维度不计分）：
1. 每个维度至少 1 条证据。
2. source="candidate" 的 quote 必须是候选人回答里的**逐字原文**，至少 8 个字，不得改写、不得拼接两处。
3. source="qa"/"jd"/"resume" 的 quote 必须来自上面 baseline 里的原文，至少 8 个字。
4. 找不到合适引用时，该维度的 evidence 给空数组，而不是编造。

只输出 JSON，格式如下（必须是合法 json）：
{
  "dimensions": [
    {"dimension":"accuracy","score":3.5,"comment":"点评不超过60字","evidence":[
       {"quote":"候选人原话片段","source":"candidate","sourceRef":"candidate"},
       {"quote":"依据原文片段","source":"qa","sourceRef":"qa"}
    ]}
  ],
  "keyPoints":[{"point":"要点原文","hit":true}],
  "oneLine":"一句话总评，不超过40字"
}`
}

export function reportSummary(args: {
  scoresJson: string
  coverage: number
  unPrepared: string[]
}): string {
  const uncovered = args.unPrepared.length > 0 ? args.unPrepared.join('、') : '（无）'

  return `以下是这场面试的逐题得分（JSON）：
${args.scoresJson}

题库命中情况：${Math.round(args.coverage * 100)}%（未准备的题：${uncovered}）

给出三条最该改的建议，每条格式：
{"dimension":"accuracy|structure|jd_fit|conciseness","problem":"问题是什么（引用一道具体题目编号）","fix":"下次怎么改，一句可执行的话"}

要求：
- 不许写鼓励话术，不许写"继续保持"。
- 每条 fix 必须能在下一场面试里被执行（例如"回答项目时先说结论再说过程，控制在 90 秒"）。
- 只输出 JSON，格式如下（必须是合法 json）：
{"topWeaknesses":[{"dimension":"accuracy","problem":"...","fix":"..."}],"nextSuggestion":"下一场重点练什么，一句话"}`
}

export function extractMeta(jdText: string): string {
  const head = jdText.slice(0, 2000)

  return `<ctx>${head}</ctx>

只输出 JSON，格式如下（必须是合法 json）：
{"role":"岗位名称","level":"校招|社招|实习|未知","keywords":["最多8个技术要求关键词"]}`
}
