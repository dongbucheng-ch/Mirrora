export function sliceReplayedText(raw: string, historyText: string, prevRoundLen: number): string {
  if (historyText && raw.startsWith(historyText)) {
    return raw.slice(historyText.length)
  }
  if (raw.length > prevRoundLen) {
    return raw.slice(prevRoundLen)
  }
  return raw
}
