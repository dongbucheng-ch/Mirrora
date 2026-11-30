# ADR-0003 · 注释禁令与「理由外置」策略

- 状态：已采纳
- 日期：2026-11-30
- 替代：AGENT.md 原「注释」一节（要求保留「为什么」注释）

## 背景

代码库累计 1431 条注释、366 行以外的大量 JSDoc/docstring，整体占源文件行数的
17%（`src/main/voice/asr.ts` 达 45%，`useRecorder.ts` 达 52%）。逐条审查后
分为四类：

| 类别 | 占比（估算） | 处置 |
|---|---|---|
| Tautology 复述代码 | ~38% | 删除 |
| Stale 引用已不存在的路径/文档 | ~15% | 删除 |
| Excuse 用注释掩盖未完成的实现 | ~7% | 删除并立 issue |
| Decision Record 记录非显然取舍 | ~40% | 迁入 ADR 后删除 |

其中 **127 处**注释引用 `docs/01`–`docs/17`、`native/apple-speech/main.swift`
等仓库中不存在的路径（`README.md` 已声明 00–20 系列废止）。

## 决策

1. **源码中禁止说明性注释**，由 ESLint 规则强制（`scripts/comment-audit/`）。
2. **功能性指令不受限**：`/// <reference>`、`@ts-ignore`、`eslint-disable`、
   `noqa`、`type: ignore`、`pragma: no cover`、`fmt:`。它们参与构建，不是说明。
3. **理由写入 ADR**，按模块主题合并（见 ADR-0004 起），不逐一记录。
4. **采用 ratchet**：仓库尚有少量例外文件，基线只降不升（`eslint-comments-baseline.json`）。
5. **Python 用 ruff 同规则**：说明性注释同样禁止，docstring 保留为
   API 文档（函数签名确实不可见的契约面），逻辑解释一律外置。

## 为什么不是「只删坏注释、保留好注释」

「好注释」与「坏注释」的判据依赖读者当下掌握多少上下文，同一段文字随代码演进
会从 Decision Record 退化成 Stale（本仓库 127 处失效引用即是证明）。保留任一类
说明性注释都会给下一个人「这里可以写注释」的信号，最终重新长出解释性文本。

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| 只删 Tautology/Stale | 改动小 | Excuse 继续掩盖问题；Decision Record 仍会漂移 | 治标不治本 |
| 保留注释、加生成式文档 | 信息不丢 | 需持续维护，且无机制阻止新增 | 维护成本高于收益 |
| **全删 + ADR + ratchet** | 单一真相；理由有归属 | 一次性大 diff | **采用** |

## 后果

- 正面：`file:line` 指名批评的抱怨点消失；理由集中在可检索的 ADR。
- 负面：改代码时看不到「为什么」，须先查 `docs/decisions/`。
- 需要同步：`AGENT.md`「注释」与「容易踩的坑」两节、`docs/README.md` 索引。

## 关联

- ADR-0004 至 ADR-0014：按模块主题承接 Decision Record。
- `docs/issues/`：Excuse 类comment对应的缺陷清单。
- `docs/process/playbook.md` §4 安全网（ratchet 机制）。
