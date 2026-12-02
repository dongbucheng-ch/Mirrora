# 0023 · 设置页页脚的「保存」不写主进程

- 严重度：高
- 状态：**已修**（2026-12-02）
- 证据：`src/renderer/src/pages/SettingsPage.vue:42`

## 现象

设置页有两个「保存」：

| 位置 | 行为 |
|---|---|
| Base URL / API Key 那一行的按钮 | 调 `settings:setLlm`，真正写主进程与 Keychain |
| 页脚的那个「保存」 | 只调 `markSaved()`，刷新 localStorage 快照 |

用户改完 URL 或 Key 后点页脚保存，界面显示「所有改动已保存」，但**主进程完全没收到**。重启后配置回到旧值。

## 根因

`SettingsPage.save()` 写于只有 localStorage 设置的年代。引入 LLM 运行时配置后，页脚保存没有同步扩展。

## 修复

1. 页脚保存先调用当前页暴露的持久化入口（`ModelPage.persistLlm`），再 `markSaved()`。
2. patch 组装抽成纯函数 `buildLlmPatch`（`lib/llmSettings.ts`），两个按钮共用，不会再次分叉。
3. `persistLlm` 开头清空上一次连接测试结果，避免旧的成功提示盖住新的失败。

## 关联

- AGENTS.md「密钥永不回传渲染层」
- Ticket 27（`session:start` 前置校验依赖 API Key）
