/**
 * 面试链路的临时开关。
 *
 * ── 为什么要有这个文件 ──────────────────────────────────
 *   调试语音链路（TTS 出声、抢话、ASR 吞字）时，每答一题都要等
 *   评分 5-10 秒、还要多听一段追问，节奏完全被打断。
 *   这里给两个独立开关，默认全关：只出题、只听、只记答案。
 *
 * ── 默认值为什么是"关" ──────────────────────────────────
 *   现阶段重点是语音体验，评分和追问都还没接进界面（报告页还没做），
 *   开着只是白白烧 token、拖慢每轮 5-10 秒。等报告页上线再默认打开。
 *
 * ── 怎么打开 ────────────────────────────────────────────
 *   MIRRORA_INTERVIEW_SCORE=1     恢复旁路评分（写 snapshot.scores）
 *   MIRRORA_INTERVIEW_FOLLOWUP=1  恢复规则追问（答得浅时深挖一层）
 *   两个互不影响，可以只开一个。
 */

/** 旁路评分（每答完一题后台跑 scoreOneTurn，只写报告，不阻塞对话） */
export const scoringEnabled = process.env.MIRRORA_INTERVIEW_SCORE === '1'

/** 规则追问（回答太短/深度没到顶时，面试官多问一层） */
export const followupEnabled = process.env.MIRRORA_INTERVIEW_FOLLOWUP === '1'
