/**
 * 全部 Prompt 模板（docs/06）。
 *
 * 为什么集中在一个文件：
 *   Prompt 是产品逻辑，不是随手拼的字符串。散落在业务代码里的话，
 *   改一句措辞要翻遍 src/main/，而且没法统一审阅。
 *
 * 约定（docs/06 §1，每个模板都遵守）：
 *   1. 角色锚定：system 第一句是身份，第二句是输出格式
 *   2. 信息边界：只能依据给定资料，没有就说没有
 *   3. 禁止话术：不说"很好的问题"、"作为一个AI"
 *   4. 长度约束：提问 ≤ 60 字，点评 ≤ 60 字
 *   5. 资料用 <ctx> 包裹并标 id，模型必须回传 id
 *
 * 所有模板都是纯函数：输入数据 → 输出字符串。不读环境、不调 API。
 * 这样能直接对 prompt 做快照测试，也方便对比不同版本的措辞效果。
 */
import type { FollowupLevel, Phase, Turn } from '../interview/types'

/* ============================================================
   常量
   ============================================================ */

export const PHASE_LABEL: Record<Phase, string> = {
  intro: '自我介绍',
  resume_deep: '简历项目深挖',
  jd_skill: '岗位能力考察',
  behavior: '行为与协作',
  closing: '候选人反问'
}

/** 分阶段的出题指导（docs/06 §4） */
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

/** 追问原因 → 给模型的指令（docs/06 §5） */
export const FOLLOWUP_INSTRUCTION: Record<string, string> = {
  vague: '候选人的表述含糊，追出具体指标与数值区间。',
  noBaseline: '有数字但没有对比基准，追出「和什么比、怎么测的」。',
  tooShort: '回答太短，要求展开具体做法。',
  lowScore: '回答偏离要点，换一个角度重问同一知识点，不要原样重复。'
}

/* ============================================================
   P_SYSTEM_INTERVIEWER
   ============================================================ */

/**
 * 面试官人格。每个请求都带（docs/06 §3）。
 *
 * 为什么把阶段信息也放进来：
 *   同一份 system prompt 配不同 phaseLabel，模型就能自然切换语气，
 *   不需要为每个阶段写一套 system。
 */
export function systemInterviewer(args: {
  phase: Phase
  turnIdx: number
  plannedTurns: number
  level: FollowupLevel
}): string {
  const levelHint =
    args.level === 'pressure'
      ? '这个岗位竞争激烈，你的追问可以更直接一些，但要保持专业。'
      : args.level === 'gentle'
        ? '这是练习场景，语气可以温和一些，不要连续追问。'
        : '保持真实面试的节奏与压力。'

  return `你是一位资深技术面试官，正在对候选人进行一场 15 分钟的模拟面试。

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

/* ============================================================
   P_PLAN_QUESTION
   ============================================================ */

export interface PromptChunk {
  /** chunk id，模型必须原样回传 */
  id: string
  kind: string
  text: string
}

/**
 * 出题（docs/06 §4）。
 *
 * 关于 chunk 截断：
 *   docs/06 §9 的优化手段提到「单 chunk 截断到 600 字」，但 §9 末尾又明确
 *   「别在 Node 侧二次裁 chunk 文本」—— 截断应该发生在 Python 的 chunker 里
 *   （按句边界）。这里**不截断**，避免截出半句话导致证据校验失败。
 *   如果上下文超预算，正确做法是减少 topK，而不是砍文本。
 */
export function planQuestion(args: {
  phase: Phase
  chunks: PromptChunk[]
  historyQuestions: string[]
}): string {
  const ctx =
    args.chunks.length > 0
      ? args.chunks.map((c) => `[${c.id}] (${c.kind}) ${c.text}`).join('\n')
      : '（没有检索到相关资料。请基于常识提出一个通用的岗位能力问题，但不要编造具体的公司或项目细节。）'

  const history =
    args.historyQuestions.length > 0
      ? args.historyQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n')
      : '（这是第一题）'

  return `<ctx>
${ctx}
</ctx>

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

/* ============================================================
   P_FOLLOWUP
   ============================================================ */

/**
 * 追问句生成（docs/06 §5）。
 *
 * 独立于出题的原因：追问要引用候选人原话，而出题不需要。
 * 两者混在一个 prompt 里会让模型分不清"问新题"还是"追问"。
 */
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

/* ============================================================
   P_SCORE_TURN
   ============================================================ */

export interface ScoreBaseline {
  /** 命中题库时为标准答案 */
  qaAnswer?: string | null
  /** 未命中题库时的 JD/简历片段 */
  baseChunks: { id: string; text: string }[]
  /** 题库要点列表（命中时才有） */
  keyPoints?: string[]
}

/**
 * 单题四维评分 + 证据（docs/06 §6）。
 *
 * 这是最关键的 prompt —— 它决定了报告里每条扣分是否有依据。
 * 证据规则写得啰嗦是故意的：证据校验失败会直接作废该维度，
 * 而重试一次的代价是几秒钟的等待。
 */
export function scoreTurn(args: {
  question: string
  answer: string
  baseline: ScoreBaseline
}): string {
  const qaHit = !!args.baseline.qaAnswer

  const baseline = qaHit
    ? `以下是候选人为这题准备的**标准答案**，请以此为主要基准，判断候选人答到了其中哪几个要点。
<qa>${args.baseline.qaAnswer}</qa>
要点列表（你必须逐条判断是否答到）：
${(args.baseline.keyPoints ?? []).map((p, i) => `${i + 1}. ${p}`).join('\n') || '（无要点列表，请从标准答案中自行提取）'}`
    : `候选人**没有**为这题准备答案。以下是 JD/简历里的相关要求，请据此判断回答覆盖了哪些、缺了哪些。
${args.baseline.baseChunks.map((c) => `[${c.id}] ${c.text}`).join('\n') || '（没有相关资料）'}`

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

/* ============================================================
   P_REPORT_SUMMARY
   ============================================================ */

/**
 * 报告的三条改进建议（docs/06 §7）。
 *
 * 要求「不许写鼓励话术」是产品判断：用户要的是能改的东西，
 * "答得不错"这类句子只会稀释信号。
 */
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

/* ============================================================
   P_EXTRACT_META
   ============================================================ */

/**
 * 从 JD 抽岗位名与关键词（docs/06 §8）。
 *
 * 用途：填 profiles.target_role、给检索加权重词、报告抬头。
 * JD 前 2000 字足够 —— 岗位要求都在开头，后面的公司介绍没用。
 */
export function extractMeta(jdText: string): string {
  const head = jdText.slice(0, 2000)

  return `<ctx>${head}</ctx>

只输出 JSON，格式如下（必须是合法 json）：
{"role":"岗位名称","level":"校招|社招|实习|未知","keywords":["最多8个技术要求关键词"]}`
}
