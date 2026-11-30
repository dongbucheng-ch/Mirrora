#!/usr/bin/env bash
#
# 让 dev 模式的应用身份与打包版完全一致。
#
# 问题：
#   npm run dev 启动的是 node_modules 里的 Electron 官方二进制，
#   Dock 显示 "Electron" + Electron 默认图标。
#   项目自己的 build/icon.icns 和 productName 只有 electron-builder 打包时才读。
#
# 第一性原理：
#   Dock 的信息**全部**来自 bundle 的 Info.plist 和可执行文件名，
#   与运行时无关。所以只能造一个"长得像正式应用"的 bundle 给 dev 用。
#
# 做法：
#   复制 Electron.app → .dev-app/mirrora.app，改四处：
#     1. CFBundleName / CFBundleDisplayName / CFBundleIdentifier
#     2. 可执行文件名 + CFBundleExecutable（Dock 进程名取自这个）
#     3. 图标 electron.icns → 项目图标
#     4. ad-hoc 重签名（改过 bundle 后原签名必然失效，arm64 上会被拒绝启动）
#   然后给 electron-vite 设置 ELECTRON_EXEC_PATH 指向它。
#
# 前置条件：build/icon.icns 必须存在。没有就先跑：
#   ./scripts/make-icons.sh <源图>
#
# 何时需要重跑：
#   - npm install / npm ci（node_modules 被重建）
#   - 更换了图标

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

SRC="node_modules/electron/dist/Electron.app"
DST=".dev-app/mirrora.app"
ICNS="build/icon.icns"
PLIST="$DST/Contents/Info.plist"

APP_NAME="mirrora"
BUNDLE_ID="com.dongbucheng.mirrora.dev"

# ---------- 前置检查 ----------
[[ -d "$SRC" ]] || { echo "找不到 $SRC，先 npm install" >&2; exit 1; }
[[ -f "$ICNS" ]] || { echo "找不到 $ICNS，先跑 ./scripts/make-icons.sh <源图>" >&2; exit 1; }

echo "→ 复制 Electron.app → $DST"
rm -rf .dev-app
mkdir -p .dev-app
cp -R "$SRC" "$DST"

# ---------- 1. Info.plist ----------
echo "→ 修改 Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleName $APP_NAME" "$PLIST"
/usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName $APP_NAME" "$PLIST" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleDisplayName string $APP_NAME" "$PLIST"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $BUNDLE_ID" "$PLIST"

# ---------- 2. 可执行文件名 ----------
# 必须和 CFBundleExecutable 一致，否则 bundle 启动失败。
# Dock 里显示的进程名就取自这个文件名。
echo "→ 重命名可执行文件"
mv "$DST/Contents/MacOS/Electron" "$DST/Contents/MacOS/$APP_NAME"
/usr/libexec/PlistBuddy -c "Set :CFBundleExecutable $APP_NAME" "$PLIST"

# ---------- 3. 图标 ----------
# Info.plist 的 CFBundleIconFile 是 electron.icns，所以直接覆盖同名文件即可
echo "→ 替换图标"
cp "$ICNS" "$DST/Contents/Resources/electron.icns"

# ---------- 4. 重签名 ----------
# 改过 bundle 内容后原签名失效。arm64 上签名无效的 app 会被 AMFI 直接拒绝，
# 表现为「启动即退出 + 零输出」。ad-hoc（--sign -）足够 dev 使用。
echo "→ ad-hoc 重签名"
codesign --force --deep --sign - "$DST" 2>&1 | tail -1

# ---------- 5. 注册 LaunchServices ----------
# 不注册的话 macOS 可能仍缓存旧的 bundle 信息（名字/图标不更新）
echo "→ 注册到 LaunchServices"
LSREG="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
"$LSREG" -f "$ROOT/$DST" 2>/dev/null || true

# ---------- 验证 ----------
echo
echo "✓ 完成"
echo
echo "  bundle:    $DST"
echo "  可执行:    $DST/Contents/MacOS/$APP_NAME"
printf "  Name:      %s\n" "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleName' "$PLIST")"
printf "  Exec:      %s\n" "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$PLIST")"
printf "  BundleId:  %s\n" "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$PLIST")"
printf "  签名:      %s\n" "$(codesign -dv "$DST" 2>&1 | grep -o 'flags=[^ ]*' | head -1)"
printf "  版本检查:  %s\n" "$(env -u ELECTRON_RUN_AS_NODE "$DST/Contents/MacOS/$APP_NAME" --version 2>&1 | head -1)"

echo
echo "现在 npm run dev 会使用它（见 package.json 的 dev 脚本）"
