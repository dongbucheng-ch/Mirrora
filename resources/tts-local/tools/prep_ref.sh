#!/usr/bin/env bash
# 把一段原始录音/视频音轨处理成 GPT-SoVITS 可用参考音频。
#
#   ./prep_ref.sh <输入> <输出.wav> [起始秒] [时长秒]
#
# 规则（参考音频直接决定"像不像"，比任何参数都重要）：
#   - 单人、无背景音乐、无混响
#   - 3~10 秒，一句到两句完整话
#   - 峰值 -3dB 左右、响度 -20 LUFS 左右
#   - 16k 单声道（引擎内部按 16k 提特征）
set -euo pipefail
IN="${1:?用法: prep_ref.sh <输入> <输出.wav> [起始秒] [时长秒]}"
OUT="${2:?缺少输出路径}"
SS="${3:-}"
T="${4:-}"

TRIM=()
[ -n "$SS" ] && TRIM+=(-ss "$SS")
[ -n "$T" ] && TRIM+=(-t "$T")

ffmpeg -hide_banner -loglevel warning -y ${TRIM[@]+"${TRIM[@]}"} -i "$IN" \
  -af "highpass=f=60, silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.05, areverse, silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.05, areverse, loudnorm=I=-20:TP=-3:LRA=11, aresample=16000" \
  -ac 1 -ar 16000 -c:a pcm_s16le "$OUT"

DUR=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT")
echo "已生成 $OUT  时长 ${DUR}s"
awk -v d="$DUR" 'BEGIN{ if (d<3) print "⚠ 太短（<3s），音色会不稳"; else if (d>10) print "⚠ 太长（>10s），首包会变慢"; else print "✓ 时长合适" }'
echo "下一步：核对这一句的逐字文本，然后 MIRRORA_TTS_REF=$OUT MIRRORA_TTS_PROMPT='<逐字文本>' npm run dev"
