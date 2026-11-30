# mirrora 存量改造文档

- 流程版本：v1（9 步 5 门禁，2026-11-30）
- 生命周期：Brainstorm → Design → Plan → Execute → Verify → Ship
- 改造性质：核心面试流程重定义 + 规范化随行；**不是**行为保持型重构
- 完整流程：[`docs/process/playbook.md`](process/playbook.md)

---

## 一、现状

**当前进度**：流程定义已完成，**九个步骤全部尚未执行**。

初步调研结论（待步骤 1–3 用命令重新核实）：

| 结论 | 说明 |
|---|---|
| 工程基线 | 构建 exit 0、typecheck 0 error、pytest 191 通过、lint 项目侧 9 error/100 warning、6 moderate 漏洞、前端零测试、无 CI |
| 架构承诺 | 三层边界、stdio 协议、SQLite 归属、密钥加密 **全部与代码一致** |
| 产品缺口 | 复盘报告不存在；UI 只能导入 resume；`preset` 恒 quick（8 题） |
| 关键隐患 | `tts.ts:80/312/317` 硬编码绝对路径，他人机器 TTS 不可用 |

---

## 二、九步与门禁

| # | 步骤 | 生命周期 | 门禁 | 状态 |
|---|---|---|---|---|
| 1 | 项目侦察 | Brainstorm | — | ⬜ |
| 2 | 产品基线重建 | Brainstorm | — | ⬜ |
| 3 | 技术基线重建 | Brainstorm | **G1** | ⬜ |
| 4 | 安全网 | 使能 | **G2** | ⬜ |
| 5 | 存量 Spec 基线化 | Design | — | ⬜ |
| 6 | 目标规格 | Design | — | ⬜ |
| 7 | 切片计划与冻结 | Plan | **G3** | ⬜ |
| 8 | 执行 | Execute | **G4** | ⬜ |
| 9 | 交付 | Ship | **G5** | ⬜ |

状态：⬜ 未开始 · 🟨 进行中 · ✅ 已完成 · ⛔ 阻塞

---

## 三、Skill 分派总表（速查）

| # | 步骤名 | 生命周期 | 必用 skill | 条件 skill |
|---|---|---|---|---|
| 1 | 项目侦察 | **Brainstorm** | `mattpocock/skills:improve-codebase-architecture` | `mattpocock/skills:research` |
| 2 | 产品基线重建 | **Brainstorm** | **无**（人工 + Explore 子代理） | `obra/superpowers:brainstorming` |
| 3 | 技术基线重建 | **Brainstorm** | `mattpocock/skills:domain-modeling` | `mattpocock/skills:diagnosing-bugs` |
| 4 | 安全网 | **使能** | `obra/superpowers:test-driven-development` | — |
| 5 | 存量 Spec 基线化 | **Design** | `github/spec-kit:/speckit-specify` | `mattpocock/skills:to-spec` |
| 6 | 目标规格 | **Design** | `mattpocock/skills:grilling` | `mattpocock/skills:grill-with-docs` |
| 7 | 切片计划与冻结 | **Plan** | `mattpocock/skills:to-tickets` | — |
| 8 | 执行 | **Execute** | `mattpocock/skills:implement` | `mattpocock/skills:code-review` |
| 9 | 交付 | **Ship** | `mattpocock/skills:pr` | `obra/superpowers:finishing-a-development-branch`、`mattpocock/skills:retro` |
| 全程 | — | — | — | `mattpocock/skills:wayfinder` |

**Verify 不设独立步骤**：分散在步骤 8 每片验证、G2 门禁自测、G4 试运行验收、G5 整体验收。

详见 [playbook §2](process/playbook.md#二skill-分派总表)。

---

## 四、目录

| 路径 | 用途 |
|---|---|
| `docs/process/playbook.md` | 完整执行流程：九步详解、skill 分派、门禁、红线 |
| `docs/records/step-N-*.md` | 九份步骤记录 |
| `docs/baseline/` | 步骤 1–3 的基线产物 |
| `docs/decisions/` | ADR（`0003` 起承接源码注释迁出的理由） |
| `docs/issues/` | 本地缺陷清单（无远端仓库，Excuse 类注释对应的实现问题） |
| `docs/CHANGELOG.md` | 文档变更记录 |

---

## 五、下一步

**步骤 1：项目侦察** —— 主 skill `improve-codebase-architecture`。

> 重启会话后 skill 才可见。当前会话无法调用 superpowers 的 15 个 skill（插件刚启用，需重启）。
