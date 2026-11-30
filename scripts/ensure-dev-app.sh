#!/usr/bin/env bash
#
# 确保 .dev-app/mirrora.app 存在且是最新的。
#
# 由 npm run dev 自动调用，不需要手动执行。
#
# 为什么需要这个"检查 + 按需重建"的包装：
#   复制 Electron.app 要 300MB，每次 dev 都做太浪费。
#   只在三种情况下重建：
#     1. bundle 不存在（首次 / npm install 后）
#     2. 可执行文件名不是 mirrora（说明是原始 Electron.app）
#     3. 项目图标比 bundle 里的新（换过图标）

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

DST=".dev-app/mirrora.app"
EXE="$DST/Contents/MacOS/mirrora"
BUNDLED_ICON="$DST/Contents/Resources/electron.icns"
SRC_ICON="build/icon.icns"

need_rebuild=false
reason=""

if [[ ! -d "$DST" ]]; then
  need_rebuild=true
  reason="bundle 不存在"
elif [[ ! -x "$EXE" ]]; then
  need_rebuild=true
  reason="可执行文件缺失（可能是原始 Electron.app）"
elif [[ -f "$SRC_ICON" && "$SRC_ICON" -nt "$BUNDLED_ICON" ]]; then
  need_rebuild=true
  reason="图标已更新"
fi

if [[ "$need_rebuild" == false ]]; then
  # 静默通过 —— dev 时不该刷屏
  exit 0
fi

echo "[dev-app] 重建应用身份：$reason"
bash "$ROOT/scripts/dev-app-identity.sh" > /dev/null

echo "[dev-app] 完成 → $DST"
