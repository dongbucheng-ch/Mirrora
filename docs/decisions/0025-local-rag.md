# ADR-0025 · 本地关键词 RAG 与检索提供者边界

- 状态：**方向与 T1–T5 已裁定（2026-12-01 人工 O-04 D / T1 / T2 / T3 / T4 A / T5 A）**
- 日期：2026-12-01
- 关联差异：D-03、D-04、D-43～D-48；C-O04-1～C-O04-5

> 方向与 T1–T5 已人工裁定；**Q8 已裁定：独立 `chunks_fts` 表 + Python 同事务显式同步，不用触发器**；**Q17/Q26/Q34/Q35/Q41/Q47/Q51/Q54/Q58：初始权重为实验基线，12 篇/30 查询 Golden Corpus，nDCG@6/MRR@6/Recall@6 调优，最终参数人工确认后冻结；相关等级 0/1/2，按查询平均，无相关文档查询单列，理想 DCG 用全部相关文档；fixtures 固定版本/校验和，只用非隐私资料**；打包验证等实现细节待 Plan。
- 关联 ADR：ADR-0008（BM25）、ADR-0010（入库解析）、ADR-0019（资料导入）、ADR-0023（评分证据）

## 背景

O-04 D 已确认：QA 资料使用 Markdown 文件/文件夹，应用内置本地轻量 RAG；不依赖外部 RAG 服务；来源可追溯；预留外部 provider。后续人工裁定 T1/T2/T3：**第一阶段不引入 Embedding 模型/推理运行时/向量索引/远程 Embedding API**，采用 **SQLite FTS5 + BM25 + jieba 中文分词 + 标题权重 + RRF**；Semantic Retriever 仅预留接口，不实现。

当前代码差距：`.md` 按纯文本读取（`parser.py:39-40`）；chunker 无 heading path/content type；检索只有 BM25（`retrieval/service.py:30-51`）；`RetrievedChunk` 缺来源元数据；`qa_items`/`qa.match` 是 Q/A 模型且未接；`source=qa` 校验 `qaAnswer`；picker 只选文件。

## 决策

1. **Markdown 优先**：QA/JD/简历均可导入 Markdown 文件或文件夹；保留标题层级、段落、列表、代码块；不强制 `Q:`/`A:`。
2. **本地关键词 RAG**：Python Engine 内用 SQLite FTS5 建全文索引；jieba 预分词后写入 FTS5；不引入 Embedding/ONNX/向量索引/远程 API。
3. **标题/正文权重**：`chunks_fts` 分列 title/heading_path/body/code；`bm25(chunks_fts, title_w, heading_w, body_w, code_w)`，标题权重大于正文。**Q17 初始实验参数：title=3.0、heading=2.0、body=1.0、code=1.0；topK=6；RRF k=60；仅初始值，Plan 用真实语料调优，不作为最终生产参数。**
4. **多路召回 + RRF**：Route A 标题/heading，Route B body/code；RRF `k=60` 融合，按 chunk_id 去重累加；同分按 chunk_id 升序。
5. **查询构造**：用现有 tokenizer 产出 token；每个 token 加双引号并转义 `"`；用 `OR` 连接，避免 FTS5 特殊字符语法错误。
6. **统一检索接口**：`RetrievalProvider` 协议；本地 FTS5 provider 为唯一实现；Semantic Retriever 仅预留接口，不实现；外部 provider 预留。
7. **来源可追溯**：检索结果返回 `documentId`、`sourcePath`、`headingPath`、`ordinal`、`charStart/End`、`contentType`、`provider`、`retrievalMode`。
8. **数据模型**：`documents` 增 `workspace_id/source_root/source_path/content_hash`；`chunks` 增 `heading_path/content_type/char_start/char_end`；新增 `chunks_fts`、`rag_index_meta`；`qa_items` legacy/可选（T5 待定）。
9. **文件夹导入（T4 A）**：`dialog:pickDirectory` + Python 递归 `.md/.txt`；保留 `source_root/source_path`；路径越界/软链接防护。
10. **索引一致性**：文档以 `(workspace_id, source_path)` upsert；`content_hash` 相同跳过；更新/删除在同一事务内同步 chunks 与 `chunks_fts`；文件夹同步新增/更新/删除（删除需确认）；不留孤儿 FTS 行。
11. **离线**：FTS5 + jieba 全本地；不联网下载模型。
12. **打包兼容**：应用启动检查 `PRAGMA compile_options` 是否含 FTS5；无则 fail fast 并提示，不静默降级。
13. **T5 A**：QA 仅作为 chunks；`qa_items` legacy 只读；`qa.match` 不进入目标方法表；`source=qa` 校验 `qaChunks`，不再用 `qaAnswer`。

## 验证结果（本机）

| 验证 | 结果 |
|---|---|
| SQLite/FTS5 | Python 3.11.15，SQLite 3.50.4，`ENABLE_FTS5`；`CREATE VIRTUAL TABLE ... fts5` 成功 |
| 未分词中文 | `unicode61` 下“后端”对“我负责后端开发”返回 0；整句才命中 → 必须预分词 |
| jieba 预分词 | “我 负责 后端 开发 使用 MySQL 和 Redis”后，“后端”“MySQL”均命中 |
| 标题/正文权重 | `bm25(title_w, body_w)` 改变排序；标题权重大→标题命中优先 |
| 特殊 token | 未加引号的 `C++`/`.NET`/`3.5` 报语法错误；`"C++"` 可命中 → 查询必须引号/转义 |
| 离线 | 无 embedding/模型/网络依赖 |
| macOS 打包 | 当前 Python 含 FTS5；PyInstaller 产物未验证 → 打包后自检 |

## 风险

| 编号 | 风险 | 缓解 |
|---|---|---|
| R-FTS5-1 | PyInstaller 产物 SQLite 无 FTS5 | 启动自检；打包 CI 验证；必要时单独评估 `pysqlite3`/重编 SQLite |
| R-FTS5-2 | jieba 分词与用户术语不一致 | 术语表；索引/查询同一分词器；真实语料调优 |
| R-FTS5-3 | FTS5 特殊字符导致查询报错 | 统一 token 引号/转义；错误降级为空 |
| R-FTS5-4 | 标题/正文权重难调 | 权重集中配置；真实语料评估 |
| R-FTS5-5 | Markdown 更新/删除产生孤儿索引 | 事务内同步；行数一致性测试 |
| R-FTS5-6 | 文件夹路径越界/软链接 | 规范化路径；限制 workspace 根目录 |

## 理由

- 第一阶段优先稳定、轻量、离线、可追溯；避免模型/运行时/向量库的依赖与打包成本。
- FTS5 + jieba 复用现有 SQLite/jieba；标题权重+RRF 在关键词层面提升召回。
- 统一 provider 接口为未来 Semantic Retriever 留口，但不提前实现。

## 备选方案

| 方案 | 优点 | 缺点 | 未采用原因 |
|---|---|---|---|
| Embedding + 向量索引 | 语义召回 | 模型/运行时/索引依赖，打包重 | T1/T2 人工裁定取消 |
| 外部 RAG 服务（LightRAG） | 功能强 | 远程依赖/隐私/网络 | O-04 D 当前不做 |
| 只保留旧 BM25 | 无改动 | 无标题权重/多路召回；Markdown 结构丢失 | 不满足 O-04 D |
| 强制 Q:/A: 格式 | 结构化强 | 用户成本高 | O-04 D 不强制 |

## 后果

- 正面：无新增依赖（FTS5 由 SQLite 提供，jieba 已有）；离线；标题/正文权重+RRF；来源可追溯。
- 负面：需 FTS5 打包自检；jieba 分词/权重/查询转义需测试；索引一致性复杂。
- 需要同步修改的文档/契约：`backend/app/rag/*`、`backend/app/ingest/*`、`backend/app/retrieval/*`、`src/shared/engine.ts`、`src/main/retrieval/index.ts`、schema 迁移。
- T4/T5 已裁定；实现待 Plan。

## 关联

- 设计：`docs/records/2.1-target-workflow-design.md` §2.3、§2.4、§4.10、§5、§7
- Grilling：`docs/records/2.1-grilling-review.md` §0.9.6、§0.9.8、§0.9.9
- 安全网：CT-03（stdio）、CT-05（Schema）、CT-06（Prompt）
