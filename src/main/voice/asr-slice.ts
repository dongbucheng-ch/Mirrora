/**
 * 从「历史重放 + 本轮新增」的识别文本里切出本轮新增。
 *
 * ── 为什么抽成独立纯函数 ───────────────────────────────
 *   Apple Speech 的 SpeechAnalyzer 在 flush 后开新 session 时，
 *   内部文本时间轴不清零，新 session 会把历史全文原样重放。
 *   所以每轮拿到的都是「上一轮累计文本 + 本轮新增」。
 *
 *   切错的两种表现（同一个根因）：
 *     · 切多了 → 本轮答案开头被吃掉（吞字）
 *     · 切少了 → 上一轮原文留在开头（拼接）
 *
 *   asr.ts 依赖 electron，没法在 node 里直接 import 做单测，
 *   所以把边界判断抽到这里，离线把每种情况测一遍。
 */

/**
 * @param raw          本轮拿到的文本（可能是 bestText 峰值版，可能更长）
 * @param historyText  上一轮结束时 ASR 累计的全部文本（重放的前缀）
 * @param prevRoundLen historyText 的长度（文本匹配失败时的长度兜底）
 */
export function sliceReplayedText(raw: string, historyText: string, prevRoundLen: number): string {
  /*
   * 优先文本匹配：重放是原样拼接，命中就精确切掉。
   *
   * ── 为什么不能只按长度切 ─────────────────────────────
   *   长度切分的前提是「重放长度 == 上一轮返回文本的长度」。
   *   bestText 兜底打破这个前提：返回给界面的是峰值版（更长），
   *   ASR 内部保留的是定稿版 —— 长度对不上，按长度切必然切错。
   */
  if (historyText && raw.startsWith(historyText)) {
    return raw.slice(historyText.length)
  }
  // 没命中（ASR 没重放 / 文本被改写）：退回长度切分
  if (raw.length > prevRoundLen) {
    return raw.slice(prevRoundLen)
  }
  return raw
}
