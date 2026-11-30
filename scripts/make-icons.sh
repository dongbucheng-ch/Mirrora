#!/usr/bin/env bash
#
# 从一张方形 PNG 生成全平台图标。
#
# 用法：
#   ./scripts/make-icons.sh /path/to/icon.png
#
# 生成：
#   build/icon.icns    macOS（10 个尺寸，16~1024）
#   build/icon.ico     Windows（7 个尺寸，16~256）
#   build/icon.png     通用/Linux（512）
#   resources/icon.png 窗口图标（512）
#
# 依赖：macOS 自带的 sips + iconutil，以及项目 .venv 里的 Pillow。
# 为什么不用 ImageMagick：macOS 不自带，多一个 brew 依赖不值得。

set -euo pipefail

SRC="${1:-}"
if [[ -z "$SRC" || ! -f "$SRC" ]]; then
  echo "用法: $0 <方形PNG路径>" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VENV_PY="$ROOT/.venv/bin/python"
if [[ ! -x "$VENV_PY" ]]; then
  echo "找不到 $VENV_PY，先建虚拟环境：uv venv --python 3.11 .venv" >&2
  exit 1
fi

echo "源图: $SRC"
sips -g pixelWidth -g pixelHeight "$SRC" | tail -2

# ---------------------------------------------------------------
# 步骤 1：处理透明圆角
#
# 很多方形图片四个角是纯黑（不是透明）。直接做图标会在浅色背景
# 上露出黑角，所以先按圆角矩形抠掉。
#
# 半径取边长的 22% —— 接近 macOS Big Sur 后的系统图标圆角，
# 这样系统再套一层圆角时几乎完全重合（实测对比过：
# 若按 80.5% 内容区留白，图标会明显比别的应用小一圈）。
# ---------------------------------------------------------------
echo
echo "[1/3] 抠圆角..."
TMP_ALPHA=$(mktemp -t mirrora-icon-XXXX).png
"$VENV_PY" - "$SRC" "$TMP_ALPHA" <<'PYEOF'
import sys
from PIL import Image, ImageDraw

src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGBA")
w, h = im.size

if w != h:
    print(f"  警告：源图不是正方形（{w}x{h}），会按最短边裁切")
    side = min(w, h)
    left, top = (w - side) // 2, (h - side) // 2
    im = im.crop((left, top, left + side, top + side))
    w = h = side

radius = int(w * 0.22)
mask = Image.new("L", (w, h), 0)
# 内缩 1px，避免边缘残留黑线
ImageDraw.Draw(mask).rounded_rectangle([1, 1, w - 2, h - 2], radius=radius, fill=255)
im.putalpha(mask)
im.save(dst)
print(f"  完成：{w}x{h}，圆角半径 {radius}px")
PYEOF

# ---------------------------------------------------------------
# 步骤 2：macOS icns
# iconutil 只接受 .iconset 目录，且文件名必须是 icon_<size>x<size>[@2x].png
# ---------------------------------------------------------------
echo
echo "[2/3] 生成 icon.icns..."
ISET=$(mktemp -d -t mirrora-iconset-XXXX).iconset
mkdir -p "$ISET"

for spec in \
  "16 16x16"   "32 16x16@2x" \
  "32 32x32"   "64 32x32@2x" \
  "128 128x128" "256 128x128@2x" \
  "256 256x256" "512 256x256@2x" \
  "512 512x512" "1024 512x512@2x"
do
  size=${spec%% *}
  name=${spec##* }
  sips -z "$size" "$size" "$TMP_ALPHA" --out "$ISET/icon_${name}.png" >/dev/null
done

iconutil -c icns "$ISET" -o build/icon.icns
rm -rf "$ISET"
echo "  build/icon.icns"

# ---------------------------------------------------------------
# 步骤 3：PNG + ICO
# ---------------------------------------------------------------
echo
echo "[3/3] 生成 png / ico..."
sips -z 512 512 "$TMP_ALPHA" --out build/icon.png >/dev/null
sips -z 512 512 "$TMP_ALPHA" --out resources/icon.png >/dev/null

"$VENV_PY" - "$TMP_ALPHA" <<'PYEOF'
import sys
from PIL import Image

src = Image.open(sys.argv[1]).convert("RGBA")
# Windows ICO 常见尺寸，256 是上限
src.save("build/icon.ico", format="ICO",
         sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
PYEOF

rm -f "$TMP_ALPHA"

echo
echo "✓ 图标生成完成"
echo
for f in build/icon.icns build/icon.ico build/icon.png resources/icon.png; do
  size=$(ls -lh "$f" | awk '{print $5}')
  dim=$(sips -g pixelWidth "$f" 2>/dev/null | tail -1 | awk '{print $2}')
  printf "  %-22s %6s  %s\n" "$f" "$size" "${dim}px"
done

echo
echo "下一步：npm run build && npx electron-builder --dir --mac"
