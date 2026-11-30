# mirrora（面试陪练）

一句话：把你准备好的 **JD + 简历 + 问答资料** 喂进去，它扮演面试官，用**语音**跟你走完一场 10–15 分钟的真实面试，
然后给你一份**每一条扣分都能点回你原句**的复盘报告。

- 交付形态：Electron 桌面应用（macOS）
- 界面：**Vue 3 + `<script setup>` + TypeScript**（分层理由见 [docs/architecture/architecture-overview.md](docs/architecture/architecture-overview.md)）
- 主进程：**TypeScript / Node**（窗口、子进程、全部 DeepSeek 调用、会话编排）
- 本地引擎：**Python sidecar**（解析、切片、jieba 分词、BM25、SQLite）
- 模型：DeepSeek API（模型名与思考强度都可配置）
- 语音输入：本地 `asr-local`（Apple Speech，离线、免费、已在你机器上验证可用）
- 语音输出：macOS 系统 TTS
- 检索：BM25 起步，向量层留插槽
- 开发方式：**你手动写代码**，这套文档是你的施工图

三层职责一句话：
**Vue 只画界面 · Node 只调度与联网 · Python 只做确定性计算。** 这条线一旦被越过，返工就从这里开始。

---

## 这套文档怎么读（现行权威）

按「产品 → 技术 → 规范流程」的次序读。历史施工图（docs/00-20）已废止，见本节末尾。

| 顺序 | 文件 | 读完你能回答的问题 |
| ---- | ---- | ------------------ |
| 1 | [AGENT.md](AGENT.md) | 代码结构、常用命令、编码规范、禁止事项（上手必读） |
| 2 | [docs/product/product-overview.md](docs/product/product-overview.md) | 这东西做什么、面向谁、边界在哪 |
| 3 | [docs/product/requirements/README.md](docs/product/requirements/README.md) | 需求编号、状态与优先级（单条见同目录 `REQ-NNN.md`） |
| 4 | [docs/product/flows/user-scenarios.md](docs/product/flows/user-scenarios.md) | 用户在什么场景下用它、主流程怎么走 |
| 5 | [docs/architecture/architecture-overview.md](docs/architecture/architecture-overview.md) | 三层怎么分、模块职责与依赖 |
| 6 | [docs/architecture/module-boundaries.md](docs/architecture/module-boundaries.md) | 模块之间允许谁调谁 |
| 7 | [docs/architecture/interface-contracts.md](docs/architecture/interface-contracts.md) | IPC / 引擎调用的契约形状（最难改的一层） |
| 8 | [docs/architecture/state-machines.md](docs/architecture/state-machines.md) | 一场面试怎么一步步往前走 |
| 9 | [docs/architecture/data-models.md](docs/architecture/data-models.md) | 数据存在哪、每张表什么字段 |
| 10 | [docs/architecture/ui-guidelines.md](docs/architecture/ui-guidelines.md) | 视觉与交互规范 |
| 11 | [docs/spec-plan/spec-workflow.md](docs/spec-plan/spec-workflow.md) | 一个功能从需求到 Task 要走哪十个阶段、每个阶段谁做 |

> 文档之间口径冲突时，产品以 `docs/product/` 为准、技术以 `docs/architecture/` 为准、流程规范以 `docs/spec-plan/` 为准。

### 历史施工图（已废止，仅作留痕）

docs 根目录的 00-20 系列与 `docs/product/user-scenarios.md`（旧版）是需求重构前的材料：**不得作为规范引用来源，也不得据以派生 Task**（Task 一律由冻结 Spec 派生）。逐份的冲突类别、现行权威与处置见 [docs/legacy-README.md](docs/legacy-README.md)。

---

## 开发的四条铁律

0. **先打通地基，再碰业务**：本地引擎能应答 / 能解析一份 PDF 并切片 / 能按查询检索出结果。
   这三件事在无界面状态下就能验证，是全项目地基的地基。
1. **再做最小闭环**（窗口能开 / key 能存 / 数据库能建 / DeepSeek 能回一句话），通了才碰任何业务代码。
   这四件事没通之前写业务，等于在流沙上盖楼。
2. **每完成一个 Task，先跑它自己的验收命令，绿了再做下一个。**
   不要"先写一大堆最后一起调"——你一个人写，出问题时没有第二个人帮你定位。
3. **接口契约一旦开写就别随手改。** 真要改，就改 [docs/architecture/interface-contracts.md](docs/architecture/interface-contracts.md)，再一次性改完所有调用点（`src/shared/` 的类型、Main、Preload、Renderer、Python 侧），不要留半新半旧。

---

## 目录结构（历史施工图，与实际不符处以代码为准）

> 本节是需求重构前的目录规划，**与当前仓库实际有出入**（例如 Python 引擎实际在 `backend/`，`src/shared/` 只有 `engine.ts` 与 `ipc.ts`）。当前结构以代码与 [AGENT.md](AGENT.md) 的「代码结构」一节为准；本节仅作设计意图留痕。

```
mirrora/
├── package.json
├── electron.vite.config.ts        # electron-vite 官方 vue-ts 模板改
├── .gitignore                     # 必须先有：挡掉 key 和数据库
├── resources/
│   └── asr-local                  # 从 ~/Documents/deepseek-harness/shiping-asr-local/helper/asr-local 拷过来
├── python/                        # ★ 本地引擎：解析 / 切片 / 分词 / BM25 / SQLite
│   ├── pyproject.toml
│   ├── requirements.txt           # pdfplumber python-docx jieba pytest
│   ├── mirrora_sidecar/
│   │   ├── __main__.py            # stdin 行循环 → JSON Lines 协议
│   │   ├── protocol.py            # 编解码 + 分发 + 异常转 {ok:false}
│   │   ├── db.py                  # sqlite3 连接 + 迁移（唯一写者）
│   │   ├── paths.py               # 所有路径由 Node 传入，不自己猜
│   │   ├── ingest/
│   │   │   ├── parser.py          # pdfplumber / python-docx / md / txt
│   │   │   ├── chunker.py         # 段落→句子→硬切，带 overlap
│   │   │   └── qa.py              # 题目-答案对解析
│   │   ├── retrieval/
│   │   │   ├── tokenize.py        # jieba + 停用词 + 英文词（jieba 缺失降级 2-gram）
│   │   │   └── bm25.py            # k1=1.2 b=0.75
│   │   └── scoring/
│   │       └── evidence.py        # 证据校验（纯函数，与 TS 侧同规则）
│   └── tests/                     # pytest
├── src/
│   ├── shared/                    # 主进程与界面共用的【契约类型】，只放 type 和常量
│   │   ├── ipc.ts                 # 通道名 + 请求/响应类型
│   │   ├── sidecar.ts             # sidecar method 名 + 请求/响应类型（对应 09 §4）
│   │   ├── models.ts              # Profile / Document / Chunk / Session / Turn / Score
│   │   ├── events.ts              # 面试事件流类型
│   │   └── text.ts                # normalize() 等两边共用的小纯函数
│   ├── main/                      # 主进程（Node）：只调度与联网，不做解析/分词
│   │   ├── index.ts               # 入口：建窗口 + 调 registerAllIpc()
│   │   ├── config.ts              # 配置读写 + safeStorage 存 key
│   │   ├── sidecar/
│   │   │   ├── client.ts          # spawn python、行缓冲、id 分发、崩溃重启
│   │   │   └── methods.ts         # 类型化的 sidecar 调用封装
│   │   ├── llm/
│   │   │   ├── deepseek.ts        # HTTP 客户端 + 流式 + 退避重试
│   │   │   ├── prompts.ts         # 提示词常量（PROMPT_VERSION）
│   │   │   └── schemas.ts         # 输出 JSON 校验（zod）
│   │   ├── interview/
│   │   │   ├── machine.ts         # 状态机核心（纯函数，0 import）
│   │   │   ├── runner.ts          # effects 执行器（全项目最复杂的文件）
│   │   │   ├── planner.ts         # 五段流程 + 出题
│   │   │   ├── followup.ts        # 追问决策
│   │   │   ├── scorer.ts          # 调 LLM + 调 sidecar 做证据校验
│   │   │   └── reporter.ts        # 报告生成
│   │   ├── voice/
│   │   │   ├── asr.ts             # asr-local 子进程封装
│   │   │   └── tts.ts             # say 子进程封装
│   │   └── ipc/                   # 每个领域一个文件
│   ├── preload/
│   │   └── index.ts               # 只暴露白名单 API，不要 open 整个 ipcRenderer
│   └── renderer/                  # ★ Vue 3 + <script setup> + TS
│       ├── index.html
│       ├── main.ts                # createApp + router + pinia
│       ├── App.vue
│       ├── pages/                 # Profiles / Interview / Report / Settings / Onboarding
│       ├── components/            # Uploader / QuestionCard / EvidencePopover / RadarChart
│       ├── stores/                # profile / session / settings
│       └── lib/
│           ├── mic.ts             # 浏览器录音 → 16k Int16 PCM
│           ├── ptt.ts             # 按住说话 + 半双工锁的界面侧
│           └── ipc.ts             # 类型化 invoke 封装
├── tests/
│   ├── unit/                      # vitest：machine / followup / normalize / 报告数学
│   └── e2e/                       # 假 LLM + 假 sidecar 跑通整场面试
└── docs/
```

### 三层边界（违反就是返工）

| 层             | 只做                                              | 绝对不做                           |
| -------------- | ------------------------------------------------- | ---------------------------------- |
| Vue renderer   | 画 snapshot、把手势变 action                      | 读文件、连网、连数据库、做业务判断 |
| Node main      | 子进程管理、LLM 调用、事件流、effects 派发        | PDF 解析、中文分词、BM25、写 SQL   |
| Python sidecar | 确定性计算（解析/切片/分词/BM25/证据校验/SQLite） | 发任何网络请求、调 LLM、管窗口     |

> 自查方法：如果你换个前端框架要改到 `src/main/` 里任何一行，说明分层漏了。

## 关键外部事实（已在本机核实，别再去试）

| 事实                                                       | 证据                                                                 |
| ---------------------------------------------------------- | -------------------------------------------------------------------- |
| `api.deepseek.com` 可达，未带 key 返回 401                 | `curl https://api.deepseek.com/models`                               |
| 机器上没有 `DEEPSEEK_API_KEY` 环境变量                     | 必须做设置页，不能假设有                                             |
| `asr-local` 可执行且 zh_CN 模型已装                        | `asr-local --locales` 返回 `installed:["zh_CN",...]`                 |
| 系统中文 TTS 存在                                          | `say -v '?'` 有 Eddy / Flo / Grandma / Grandpa (zh_CN)               |
| DeepSeek 当前模型名是 `deepseek-flash` / `deepseek-v4-pro` | 官方「模型 & 价格」页；**不要硬编码**，启动时 GET /models 拉一次兜底 |
