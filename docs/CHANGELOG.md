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

## 2026-12-01 · 流程 v2（双轨，已废止）

- 重写 `docs/process/playbook.md`：三阶段双轨结构，G1 拆为 G1a（结构）/ G1b（产品+行为），
  新增 SCOPE 节点，安全网拆「通用层 / 按轨补充层」，补齐失败回退边。
- 新增 `docs/decisions/0016-scope.md`：本次范围定为 B-only，轨道 A 正式关闭。
- 新增 `docs/records/A-track-closed.md`，删除 `step-5-spec-baseline.md`。
- 记录文件按新编号重命名：`0.1-recon` / `0.2-product-baseline` / `0.3-behavior-baseline` /
  `1-safety-net` / `B-design` / `B-plan` / `B-execute` / `ship`。
- `docs/decisions/0002-process.md` 标记为已废止。
- 重写 `docs/README.md` 看板，反映真实进度与 Slice 0–7 的定位（前置卫生，非基线）。

## 2026-12-01 · 流程 v3（单轨）

- `docs/process/playbook.md` 去掉双轨结构：只保留一条流程，门禁收敛为 G1–G6。
- 记录文件改为中性编号：`2-design` / `3-plan` / `4-execute`；删除 `A-track-closed.md`。
- ADR-0016 改写为「本轮只做核心流程重定义」，不再使用 A/B 轨道表述。
- 重写 `docs/README.md` 看板。
