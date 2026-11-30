# 文档变更记录

## 2026-11-30 · 注释清扫

- 新增 `ADR-0003`–`ADR-0015`：注释禁令与按模块主题承接的 13 份决策记录（ASR、TTS、录音、
  状态机、检索、证据校验、入库、引擎传输、渲染层、LLM、桌面外壳、持久化）。
- 新增 `docs/issues/0001`–`0011`：注释审查中识别的实现缺陷（其中 5 条经代码核实为真）。
- 新增 `.claude/skills/delete-comment/`：可重复的注释清理流程。
- 新增 `scripts/comment-audit/`：注释抽取、校验、删除工具（TS/Vue/Python）。
- 新增 ESLint 规则 `mirrora/no-comments` + `eslint-comments-baseline.json`（ratchet）。
- 删除源码中全部说明性注释（1466 个注释单元），保留功能性指令。
- `AGENT.md`：「注释」一节改为禁令 + ratchet；「坑」章节修正失效引用、删除已失效条目。

## 2026-11-30 · 建立

- 新增 `docs/process/playbook.md`：9 步 5 门禁完整流程，含 Skill 分派总表（命名空间化）、门禁速查、红线、裁剪说明、已评估未采用方案。
- 新增 `docs/README.md`：状态看板 + Skill 分派速查。
- 新增 9 份步骤记录骨架 `docs/records/step-1` … `step-9`。
- 新增 `docs/decisions/0001-adr-template.md`、`0002-process.md`。
- 建立 `docs/baseline/` 目录，供步骤 1–3 写入基线产物。

## 待办

- [ ] `/setup-matt-pocock-skills`（选本地文件模式）
- [ ] 步骤 1 执行（主 skill `improve-codebase-architecture`）
