# mirrora（面试陪练）

本地运行的求职面试模拟桌面应用。导入目标岗位的 JD、自己的简历与问答资料后，应用扮演面试官，
通过语音完成一场结构化模拟面试，并在结束后生成**可回溯到原始回答的证据化复盘报告** ——
报告中每一条扣分都能点回你的原句。

- 交付形态：Electron 桌面应用（macOS）
- 界面：Vue 3 + `<script setup>` + TypeScript
- 主进程：TypeScript / Node（窗口、子进程、全部 DeepSeek 调用、会话编排）
- 本地引擎：Python sidecar（解析、切片、jieba 分词、BM25、SQLite）
- 模型：DeepSeek API（模型名与思考强度可配置）
- 语音输入：本地 `asr-local`（Apple Speech，离线）
- 语音输出：GPT-SoVITS → CosyVoice2 → `say` 三级降级
- 检索：BM25 + RRF 融合（向量层留有插槽，当前恒返回空）

三层职责：**Vue 只画界面 · Node 只调度与联网 · Python 只做确定性计算。**

---

## 当前状态

| 项 | 状态 |
|---|---|
| 核心面试流程（出题 → 播报 → 作答 → 下一题） | 可用 |
| 评分与规则追问 | 已实现，**默认关闭**（`MIRRORA_INTERVIEW_SCORE` / `MIRRORA_INTERVIEW_FOLLOWUP`） |
| 复盘报告（T14/T15） | **未实现**，`session:end` 返回占位 `reportId` |
| 资料导入 | 引擎支持 `jd`/`resume`/`qa`；界面只能导入 `resume`，向导里的上传是模拟的 |
| 面试套餐 | `preset` 被硬编码为 `quick`（8 题），`standard`（15 题）不可达 |

已有测试：Python 199 个用例（pytest）、前端 60 个（vitest，覆盖 `machine.reduce`、`sessionView`、IPC 通道清单、引擎方法与信封形状）。
已有 CI：`.github/workflows/ci.yml`，Node 与 Python 两个 job。

已知缺陷与决策记录见 `docs/issues/` 与 `docs/decisions/`。

---

## 文档怎么读

| 顺序 | 文件 | 读完能回答的问题 |
| ---- | ---- | ---------------- |
| 1 | [AGENTS.md](AGENTS.md) | 代码结构、命令、编码规范、禁止事项、常见坑（**上手必读**） |
| 2 | [docs/README.md](docs/README.md) | 改造流程的状态看板 |
| 3 | [docs/process/playbook.md](docs/process/playbook.md) | 存量改造的 v3 流程（六阶段六门禁） |
| 4 | [docs/decisions/](docs/decisions/) | 每个技术决策的理由（ADR-0003 起） |
| 5 | [docs/issues/](docs/issues/) | 已确认的缺陷 |
| 6 | [docs/pitfalls.md](docs/pitfalls.md) | 20 条跨模块陷阱（改语音/引擎/面试/存储前必读） |

> **文档之间口径冲突时，技术以 `docs/decisions/` 的 ADR 为准，结构与命令以 `AGENTS.md` 为准。**
> 本文只做入口，不复制技术细节。

---

## 三条工作准则

1. **改代码前先看对应的 ADR。** 源码里禁止说明性注释（ADR-0003），「为什么」全在 `docs/decisions/`。
2. **每片改动先跑它自己的验证命令，绿了再继续。** 见「提交前必检」。
3. **契约变更一次性改完所有调用点。** `src/shared/engine.ts` 的方法表与 Python 侧的 `@method`
   注册由 `npm run check:engine-contract` 强制对齐，只改一侧会立刻失败。

---

## 快速开始

```bash
npm ci                                  # 安装 Node 依赖
.venv/bin/pip install -r backend/requirements.txt   # 安装 Python 依赖
npm run dev                             # 启动开发环境
```

`npm run dev` 会先跑 `dev:identity` 生成 `.dev-app` bundle（麦克风权限依赖它），
再用 `electron-vite dev` 启动。**不要替换成 `npx electron-vite dev`** —— 原因见
[AGENTS.md 的「坑」#1](AGENTS.md#1-npm-run-dev-不能替换成-npx-electron-vite-dev)。

---

## 提交前必检

```bash
npm run typecheck          # 主进程 + 渲染层 + 测试文件
npm run lint               # ESLint，含注释 ratchet
npm test                   # vitest
npm run build              # electron-vite 打包
(cd backend && ../.venv/bin/python -m pytest -q)
npm run check:engine-contract   # 改过引擎方法时必跑
```

CI 会跑同样的集合，见 `.github/workflows/ci.yml`。

---

## 关键外部事实（已在本机核实）

| 事实 | 证据 |
| --- | --- |
| `api.deepseek.com` 可达，未带 key 返回 401 | `curl https://api.deepseek.com/models` |
| 机器上没有 `DEEPSEEK_API_KEY` 环境变量 | 必须做设置页，不能假设有 |
| `asr-local` 可执行且 zh_CN 模型已装 | `asr-local --locales` 返回 `installed:["zh_CN",...]` |
| 系统中文 TTS 存在 | `say -v '?'` 有 Eddy / Flo / Grandma / Grandpa (zh_CN) |

DeepSeek 的模型名会变，**不要硬编码**，启动时 GET `/models` 拉一次兜底。
