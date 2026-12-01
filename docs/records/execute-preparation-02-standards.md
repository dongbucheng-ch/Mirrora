# Execute Preparation · STEP 2 工程规范决策清单

- 日期：2026-12-01
- 性质：**候选清单**。标「待裁定」的条目必须由用户确认后才成为正式规范；已冻结的 ADR 只引用，不改写。
- 规范权威来源：`docs/decisions/`（ADR）> `AGENTS.md` > `docs/process/playbook.md`。本文件不新增独立规范体系。
- 与 G3 的关系：本轮只补「执行标准」，不改 Q1–Q60、R11-01～12、ADR-0017～0031。

## 说明

下表每项标注：现状（审计证据）、风险、推荐执行方式、自动化验证、是否 Execute 前置、是否需要用户裁定。

「已存在且有效」的规范不再重复列举，只在必要处引用 AGENTS.md / ADR 原文。

---

## A. 前端（Renderer / Vue）规范

| 编号 | 规范 | 现状 | 风险 | 执行方式 | 自动化验证 | 前置 | 待裁定 |
|---|---|---|---|---|---|---|---|
| F-01 | 组件职责与拆分：页面只编排，业务组件单一职责；单文件超 ~300 行视为拆分信号 | `InterviewPage.vue` 566 行、`SetupWizard.vue` 829 行、`RagPage.vue` 478 行、`SessionsPage.vue` 422 行 | 改动易冲突、可测性差 | 切片内顺手拆分，不单独开重构片 | 无行数 lint；靠评审 | 否 | 是（是否设行数信号） |
| F-02 | `<script setup lang="ts">` + Composition API | 已由 `vue/block-lang` 强制（`eslint.config.mjs:38`） | — | 保持 | ESLint | 是 | 否（已有效） |
| F-03 | Composable 只做复用逻辑，不含业务真相；`useXxx` 命名 | `composables/` 与 `lib/` 并存，边界靠人工 | 状态来源分叉 | 评审检查；新增 composable 时标注归属 | 无 | 否 | 是（`lib/` 与 `composables/` 是否合并口径） |
| F-04 | 渲染层不维护业务真相，状态以 Main 事件流为准 | `sessionView.ts` 已是纯 reducer（49 用例里的 `sessionView.test.ts` 覆盖） | 双写状态 | 保持；新增 UI 状态必须标明「视图态」 | 评审 | 是 | 否（已冻结，ADR-0012） |
| F-05 | IPC 调用只经 `window.api`，禁止直接 `ipcRenderer` / Node 模块 | 实测 renderer 无 `fs`/`ipcRenderer` 引用（`grep` 结果仅 `window.api`） | 越权访问 | 保持 | ESLint `no-restricted-imports` 可加；当前无 | 是 | 是（是否加限制规则） |
| F-06 | 异步错误必须落到视图态（notice/error），不得静默 `catch {}` | `no-empty allowEmptyCatch` 放行空 catch（ADR-0003 语义） | 吞错 | 评审 + `session:error`/`notice` 约定 | 无 | 是 | 是（是否需要「catch 必须产生 notice」的评审清单） |
| F-07 | 前端测试：纯逻辑（reducer/composable）必须单测 | 49 用例覆盖 machine/sessionView/contract/asr-merge；页面组件无测试 | 页面回归靠手测 | 新增纯逻辑必须带测试；组件测试按需 | vitest | 是 | 否 |

---

## B. Node.js / Electron Main 规范

| 编号 | 规范 | 现状 | 风险 | 执行方式 | 自动化验证 | 前置 | 待裁定 |
|---|---|---|---|---|---|---|---|
| M-01 | 依赖方向：Main 可依赖 shared，禁止依赖 renderer | 实测无 renderer 反向依赖 | 循环依赖 | 评审 | ESLint `import/no-restricted-paths` 未启用 | 是 | 是（是否引入该规则/插件） |
| M-02 | IPC handler 必须用 `toResult()` 包裹，禁止把异常抛给渲染层 | 6 个 `ipc/*.ts` 均实现本地 `toResult`（`engine.ts:5`、`interview.ts:17`、`voice.ts:11` 等），**5 份重复实现** | 行为漂移 | 抽到 `ipc/result.ts` 单点 | 评审 + 单测 | 是 | 是（是否允许在 Execute 中抽公共 `toResult`） |
| M-03 | IPC 通道命名 `域:动作`，错误码只从 `src/shared/ipc.ts` 取 | 41 个唯一通道，命名一致 | — | 保持 | 无静态检查（通道为字符串字面量） | 是 | 是（是否加通道常量表 + 契约测试） |
| M-04 | 引擎调用必须带超时；长任务用 `LONG_TIMEOUT_MS` | `client.ts:42-43` 默认 30s / 长任务 300s，`call()` 强制 timer | 挂死 | 保持 | 评审 | 是 | 否 |
| M-05 | 子进程生命周期：spawn 后必须可 stop；退出清理必须覆盖全部子进程 | `before-quit` 只关 asr（`index.ts:282-284`）与 engine（`292-294`），**TTS 未在退出路径关闭** | 残留子进程 | 在 Execute 的清理切片修复；本阶段只登记 | 手工 `ps` 验证 | 是 | 是（是否把 TTS 清理列为 Execute 前置修复） |
| M-06 | 会话运行态必须有界：`runner.ts` 的 `runners` Map 需在结束时删除 | `runner.ts:78` 全局 Map，`endSession` 是否删除需核查 | 内存泄漏 | Execute 切片处理 | 单测 | 否 | 否 |
| M-07 | Main 不解析 PDF / 不分词 / 不写 SQL | 实测无违规（SQL 全在 backend） | 架构破坏 | 保持 | 评审 + grep | 是 | 否（AGENTS.md:260-267 已冻结） |
| M-08 | LLM 输出必须过解析 + Gate；JSON 用 `response_format: json_object` | `deepseek.ts:67` 已开 json_object；解析器有多级兜底（`311-337`） | 模型返回脏 JSON | 保持；新增规划/报告调用必须复用同一解析器 | 单测（解析器） | 是 | 否（Q10 已裁定） |
| M-09 | Node 单测范围：纯函数与状态机必须测；子进程/Electron API 用注入或 fake | 目前只有 machine/sessionView/contract/asr-merge | 编排层无保护 | 新增纯函数必须带测试 | vitest | 是 | 否 |

---

## C. Python Sidecar 规范

| 编号 | 规范 | 现状 | 风险 | 执行方式 | 自动化验证 | 前置 | 待裁定 |
|---|---|---|---|---|---|---|---|
| P-01 | 分层：handler（校验+组装）/ service（编排+事务）/ repository（唯一 SQL）/ 纯函数 | `backend/README.md:50-93` 明文约定；实测 `grep "SELECT |INSERT " app/*/handlers.py` 无输出 | SQL 外泄 | 保持 | 自查 grep（可脚本化） | 是 | 是（是否把该 grep 变成脚本门禁） |
| P-02 | stdout 只允许协议 JSON；日志只走 `app.core.logging`（stderr） | `__main__.py:31-32` 把 `sys.stdout` 重定向到 stderr，只有 `write()` 写真实 stdout | 协议污染 | 保持 | 协议测试 | 是 | 否 |
| P-03 | 每个请求独立 `connect()`/`close()`，事务显式 BEGIN/COMMIT | `connection.py` + service 层保持一致 | 连接泄漏/锁 | 保持 | 测试 + 评审 | 是 | 否 |
| P-04 | 类型标注：公共函数必须有参数/返回标注 | 现状普遍有 `from __future__ import annotations` 与标注，但**无类型检查器验证** | 标注失真 | 引入类型检查（见 P-05）或人工评审 | 无 | 否 | 是（见 P-05） |
| P-05 | Python 静态质量：是否引入 ruff / mypy / pyright | 无任何 Python lint/类型工具（`requirements.txt`、`pyproject.toml` 均无） | 未使用导入、命名、明显类型错误无拦截 | 候选：ruff（格式化+lint）/ mypy 或 pyright（类型） | 新增 CI step | 否 | **是（引入新工具需裁定）** |
| P-06 | 新引擎方法必须：`@method` 注册 + `src/shared/engine.ts` 同步 + `check:engine-contract` 通过 | 14 个方法一致 | 契约漂移 | 保持 | `npm run check:engine-contract` | 是 | 否 |
| P-07 | 迁移文件只新增不改旧；文件名 `NNN_slug.sql` | `migrate.py:13` 正则强制；现状只有 001 | 历史库不可迁移 | 保持 | 迁移测试 | 是 | 否 |
| P-08 | 测试：纯函数直测；DB 用临时文件；不用真实用户数据 | `backend/tests/` 191 用例；fixtures 为 sample pdf/docx | 隐私外泄 | 保持 | pytest | 是 | 否 |
| P-09 | 覆盖率 ratchet 只升不降（当前 76.55%） | CI 已强制（`ci.yml:72`） | 质量回退 | 保持；新增代码需自带测试 | `npm run test:py:cov` | 是 | 否 |

---

## D. 跨进程规范

| 编号 | 规范 | 现状 | 风险 | 执行方式 | 自动化验证 | 前置 | 待裁定 |
|---|---|---|---|---|---|---|---|
| X-01 | Renderer 不直接访问 DB/文件/网络 | 实测无违规 | 越权 | 保持 | 评审 | 是 | 否 |
| X-02 | Main ↔ Python 只走 stdio JSON Lines；Node 唯一 LLM 发起方 | `client.ts` 单通道；LLM 只在 `src/main/llm/` | 职责破坏 | 保持 | 评审 | 是 | 否 |
| X-03 | IPC 结果统一信封 `{ok,data}|{ok:false,code,message}` | 已实现，但 `toResult` 有 5 份副本 | 形状漂移 | 抽公共实现 | 契约测试（新增） | 是 | 是（见 M-02） |
| X-04 | stdio 请求/响应/进度事件形状固定：`{id,method,params}` / `{id,ok,data|error}` / `{id,event:'progress',progress}` | `protocol.py:14-19,47-50`；`engine.ts:1-30` | 解析失败 | 保持 | 形状测试（新增） | 是 | 是（是否本轮补形状测试） |
| X-05 | 契约变更必须两侧同改并单独成片 | ADR-0022；`check:engine-contract` 只保方法名 | 只改一侧 | 保持 + 形状测试 | 方法名 + 形状 | 是 | 否 |
| X-06 | 事件命名 `域:动作`，事件载荷必须可序列化且带 `turnId`/`sessionId` 关联 | `SessionEventPayload` 13 种（`src/shared/ipc.ts:23-43`） | 事件无法关联 | 保持；新增事件必须带关联 id | 类型 + 评审 | 是 | 否 |
| X-07 | 超时/取消/重复消息：请求必须超时；过期结果按 epoch/turnId 丢弃 | 请求有超时；**会话层无 epoch**（Design 已定，未实现） | 迟到结果污染 | Execute 切片实现 | 单测 | 否 | 否 |
| X-08 | 状态机转换必须是纯函数，非法转换返回 ignore 且不改状态 | `reduce()` 已如此，31 用例覆盖 | 状态被写坏 | 保持 | vitest | 是 | 否 |
| X-09 | TTS 合成/播放资源边界：合成在 sidecar，播放只在 Renderer，Main 转发并做 generation 校验 | 现状：`WHOLE_UTTERANCE` 默认整句、`presynth` 受 `activeTurnId` 限制 | 取消/串音 | Execute 按 ADR-0028 实现 | 状态机+协议测试 | 否 | 否 |
| X-10 | 运行时边界校验：IPC 入参、stdio 响应、LLM 输出必须有轻量校验器 | 无（`contracts.md:54` 明确） | 脏数据静默传播 | Q21 已裁定手写校验器 | 单测 + 契约测试 | 是 | 是（落地范围：仅新增代码 vs 全量） |

---

## 三、与 G3 已确认内容的关系

| 检查项 | 结论 |
|---|---|
| 是否改 Q1–Q60 裁定 | 否；本文件只补执行方式 |
| 是否改 ADR-0017～0031 | 否；引用为主 |
| 是否新增 Gate | 否；沿用 G4/G5 |
| 是否改 v3 生命周期 | 否 |
| 是否引入新依赖 | 仅 P-05 可能引入 Python lint/类型工具，**待裁定** |

## 四、需要用户裁定的条目汇总

1. **P-05**：是否引入 Python 静态检查（ruff / mypy / pyright）。
2. **M-02 / X-03**：是否允许在 Execute 前抽公共 `toResult`（涉及 5 个 ipc 文件）。
3. **M-05**：TTS 退出清理是否作为 Execute 前置修复（当前 `before-quit` 未关 TTS）。
4. **F-05 / M-01**：是否引入 ESLint 限制规则（renderer 禁 Node 模块、main 禁 renderer 反向依赖）。
5. **X-04 / X-10**：契约形状测试与运行时校验器的本轮范围（仅新增代码 vs 全量补齐）。
6. **F-01**：是否设「组件行数信号」作为评审阈值。
7. **P-01**：是否把 `handlers.py` 无 SQL 的 grep 变成脚本门禁。
8. **C-01～C-04**（审计文档失真）：是否在本轮修正 `contracts.md` / `README.md` / `docs/README.md` / `AGENTS.md` 的过期口径。
