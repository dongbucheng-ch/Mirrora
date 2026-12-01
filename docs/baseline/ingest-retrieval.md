# 当前入库与检索基线

- 基线提交：`c08821d`（2026-12-01）
- 来源：`docs/records/0.3-behavior-baseline.md` §2、§6、§7、§8、§9
- 用途：解析、切片、BM25、textfix 的事实参照

---

## 一、入库链路

```
RagPage → doc:ingest({profileId,kind,paths[]})
→ main ipc/doc 逐 path 串行
→ engine.call('doc.ingest', timeout 300s)
→ Python ingest_file
   → connect → profile_exists
   → emit_progress parsing
   → parse_file
   → emit_progress chunking
   → chunk_text
   → emit_progress indexing
   → BEGIN → INSERT documents(indexing) → INSERT chunks → mark_ready
   → COMMIT
→ 返回 {documentId,chunkCount,qaCount:0,charCount}
→ doc:progress 广播 → 渲染层刷新
```

- 同档案新 JD 入库前删除旧 JD `backend/app/ingest/repository.py:45-49`。
- `qaCount` 恒 0；`qa.py` 为空实现；`qa_items` 无写入。

## 二、解析（parser）

| 项 | 事实 |
|---|---|
| 支持的扩展名 | `.txt`、`.md`、`.pdf`、`.docx` `backend/app/ingest/parser.py:10-17` |
| 分派 | 按后缀，不按 kind `parser.py:39-49` |
| TXT/MD | UTF-8，失败回退 GBK `parser.py:67-77` |
| PDF | `pdfplumber` 逐页 `extract_text`，页间 `\n\n` `parser.py:80-106` |
| DOCX | `python-docx`，按 body 顺序，表格行用竖线分隔后展平 `parser.py:109-150` |
| 文件上限 | 20 MiB `backend/app/core/config.py:28` |
| 归一化 | 兼容字符折叠、CRLF、行尾空格、连续空行、首尾空行 `parser.py:177-196` |
| 空文本 | 视为失败，不静默成功 `parser.py:59-60` |

## 三、切片（chunker）

| 项 | 事实 |
|---|---|
| 段落 | `\n\s*\n+` 切段 `backend/app/ingest/chunker.py:8` |
| 句子 | 中文 `。！？；` 后切；英文 `.`/`!`/`?` 后接空白才切 `chunker.py:10` |
| 装箱 | 目标 420 字，重叠 80 字 `core/config.py:11-12` |
| 超长 unit | 按 `target_chars` 硬切 `chunker.py:50-69` |
| 重叠 | 新块前拼上一块尾部最多 80 字 `chunker.py:72-95` |
| 上限 | 单文档 20 000 chunks `config.py:29` |
| 空块 | 丢弃 `chunker.py:32` |

## 四、分词（tokenize）

| 项 | 事实 |
|---|---|
| ASCII | `[a-z0-9][a-z0-9+#._-]*`，小写 `backend/app/retrieval/tokenize.py:113,188-190` |
| 中文 | jieba `lcut`，strip + 小写 `tokenize.py:203-208` |
| jieba 不可用 | CJK 连续串 2-gram 回退 `tokenize.py:215-224` |
| 延迟加载 | 失败置 `_jieba_failed` 并告警 `tokenize.py:126-151` |
| 过滤 | 停用词、纯标点、无意义单汉字、单字符 ASCII 非数字 `tokenize.py:236-246` |
| 去重 | `_filter_tokens` 全局去重并保序 `tokenize.py:227-253` |
| 词频 | `term_frequencies` 累加；但入库传入的是已去重 token，因此每词频次实际为 1 `repository.py:80` |

## 五、BM25

| 项 | 事实 |
|---|---|
| 参数 | `K1=1.2`、`B=0.75` `backend/app/retrieval/bm25.py:11-12` |
| IDF | `log((N-df+0.5)/(df+0.5)+1)` `bm25.py:65-68` |
| 文档长度 | `sum(term_freqs.values())` `bm25.py:24-26` |
| 打分 | 标准 BM25 TF/长度归一化 `bm25.py:73-95` |
| 过滤 | 按 `kinds` 过滤池子，统计只基于过滤后池子 `bm25.py:98-130` |
| 保留 | 分数 >0 才保留 |
| 排序 | `(-score, chunk_id)` 升序 tie-break |
| 截断 | `top_k`，默认 6 |
| 索引 | 无倒排表/FTS；每次查询现场统计 `n_docs`、`avgdl`、`doc_freq` |

## 六、Node 侧检索编排

| 项 | 事实 |
|---|---|
| 默认 topK | 6 `src/main/retrieval/index.ts:6` |
| 并行 | BM25 与 `vectorRank` 并行 `index.ts:27-36` |
| 向量 | `vectorRank` 恒返回 `[]` `index.ts:8-17` |
| 融合 | 两路都非空才 `fuse`；当前只有 BM25，走单列表分支 `index.ts:38-42` |
| RRF | `RRF_K=60`，只融合名次 `hybrid.ts:3-25`；当前不可达 |
| 去重 | `dedupeByChunkId` 无调用者 `hybrid.ts:27-33` |

## 七、文本后处理（textfix）

| 项 | 事实 |
|---|---|
| 入口 | `session:answer` 的 voice 分支 → `text.postprocess` `src/main/ipc/interview.ts:121-139` |
| 清洗 | 删纯语气词、上下文语气词、口语赘词，压缩空白/标点，合并中英文空格，去重复片段 `backend/app/retrieval/textfix.py:8-47` |
| 词表 | 从 chunks 建 jieba 词表 + 内置术语表，pypinyin 精确/模糊音 key `textfix.py:53-72,133-158` |
| 纠错 | 未登录词按拼音找同长候选，记录 `(原词,候选)` `textfix.py:162-199` |
| 缓存 | `(db_path, profile_id) → Lexicon` `handlers_text.py:13,61-65` |
| 失效 | 入库成功后 `text.invalidateLexicon` fire-and-forget `src/main/ipc/doc.ts:85` |
| 用途 | 纠错结果只用于展示；证据校验用原始转写 `raw` |

## 八、持久化与失败

| 项 | 事实 |
|---|---|
| 表 | `documents`、`chunks` 真实读写；`qa_items` 仅 DDL |
| 事务 | document + chunks + ready 同一事务 |
| 失败 | `mark_failed` 写 failed 文档并 re-raise；失败记录本身失败只 warn |
| 进度 | `parsing 0.05`、`chunking 0.35`、`indexing 0.7`，Node 乘 100 |
| 空切片 | `BadParams` |
| 超限 | `BadParams` |
| 档案不存在 | `NOT_FOUND` |
| 路径非绝对 | `BAD_PARAMS` |
| kind 非法 | `BAD_PARAMS` |

## 九、测试覆盖

| 模块 | 用例 |
|---|---:|
| parser | 29 |
| chunker | 25 |
| tokenize | 19 |
| bm25 | 26 |
| handlers（doc/profile/retrieval/evidence） | 35 |
| db/schema | 17 |

未覆盖：`qa` 解析、`textfix`、文本后处理 handler、入库进度事件、PDF/DOCX 失败分支（fixture 存在时才有）。
