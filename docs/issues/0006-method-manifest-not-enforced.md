# 0006 · 引擎方法清单自检未落地

- 严重度：中
- 状态：已修（2026-11-30，Slice 5）
- 证据：`backend/app/core/protocol.py:58` 的 `@method("engine.manifest")`、`src/shared/engine.ts:213` 的 `ENGINE_METHODS`、`scripts/check-engine-contract.mjs`

## 现象

`src/shared/engine.ts` 声明 `method_manifest` 用于「启动自检 —— 主进程调 method_manifest
对比，发现不一致就警告」。实际启动自检（`src/main/index.ts`）只做 `ping` 与 `db.migrate`，
没有调用 `method_manifest`；Python 侧是否存在该方法亦未在本次核查中确认。

后果：跨语言契约（AGENT.md「禁止修改接口契约后只改一侧」）目前仅靠人工保证，
新增/改名方法时不会在启动阶段暴露不一致。

## 修复方向

确认 Python 是否注册 `method_manifest`；若无则补上，并在启动自检中对比 `src/shared/engine.ts`
的手写方法清单。不一致时输出明确告警（不阻断启动）。
