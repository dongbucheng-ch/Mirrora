# mirrora 本地引擎（Python sidecar）

Electron 主进程以子进程方式启动，通过 **stdio JSON Lines** 通信。
不做网络请求、不调 LLM —— 只做确定性计算：解析、切片、分词、BM25、SQLite。

## 为什么不是 HTTP

端口冲突、僵尸进程、安全面、打包复杂度，四项全是负收益，而唯一的收益（curl 调试）用 `__main__` 的 REPL 就能替代。
协议形状与错误码见 [interface-contracts.md §3](../docs/architecture/interface-contracts.md)（stdio 单行 JSON，定义位置 `src/shared/engine.ts`、`backend/app/core/protocol.py`）。

## 快速开始

```bash
cd backend

# 依赖装在项目根的 .venv（Python 3.11）
uv pip install --python ../.venv/bin/python -e ".[dev]"

# 跑测试
../.venv/bin/python -m pytest

# 手工验证协议
../.venv/bin/python -m app <<'EOF'
{"id":"1","method":"ping","params":{}}
{"id":"2","method":"nope","params":{}}
EOF
```

期望：

```json
{"id": "1", "ok": true, "data": {"pong": true}}
{"id": "2", "ok": false, "error": {"code": "UNKNOWN_METHOD", "message": "未知方法 'nope'；已注册：..."}}
```

## 已实现的方法

| 方法 | 说明 |
|---|---|
| `ping` | 连通性检查 |
| `db.migrate` | 建表/迁移，返回 user_version |
| `profile.save` / `profile.list` | 档案增改 / 列表（带资料齐全度） |
| `doc.ingest` | 解析 → 切片 → 分词 → 写库，发进度事件 |
| `doc.list` / `doc.preview` / `doc.delete` | 文档元信息 / 切片预览 / 删除（级联） |
| `retrieval.search` | BM25 检索，返回 topK |
| `evidence.validate` | 证据校验（纯函数，不碰库） |

**未实现**（见文件顶部 TODO）：`qa.match`（依赖 `ingest/qa.py`）。

## 分层约定

每个业务包三件套，职责单向依赖：

```
handlers.py     controller：参数校验 → 调 service → 组装 camelCase 响应
                  ✗ 不写 SQL  ✗ 不开事务  ✗ 不 json.loads
service.py      编排：调纯函数（parser/chunker/bm25）+ repository + 事务边界
                  ✗ 不写 SQL
repository.py   数据访问：唯一的 SQL 出口
                  ✗ 不抛业务异常（由上层按 rowcount 判断）
```

```
ingest/
├── parser.py       纯函数：文件 → 文本
├── chunker.py      纯函数：文本 → 切片
├── qa.py           TODO(T07)
├── repository.py   documents/chunks 的 SQL
├── service.py      解析→切片→写库的编排 + 事务
└── handlers.py     4 个 @method

retrieval/
├── tokenize.py     纯函数：文本 → token
├── bm25.py         纯函数：打分排序
├── repository.py   chunks 的读取 SQL
├── service.py      读库→打分→回表→组装
└── handlers.py     1 个 @method

scoring/
├── evidence.py     纯函数：证据校验
└── handlers.py     1 个 @method

store/
├── connection.py   连上（PRAGMA）
├── migrate.py      建表
├── introspect.py   自检
├── schema/         001_init.sql
├── repository_profile.py  profiles 的 SQL
├── service_profile.py     档案业务逻辑
└── handlers_profile.py    2 个 @method
```

**自查**：`grep -nE "SELECT |INSERT |UPDATE |DELETE " app/*/handlers.py` 必须无输出。

## 端到端手工验证

```bash
cd backend
DB=/tmp/t.db; rm -f $DB
PDF=$(pwd)/tests/fixtures/sample_cn.pdf

# 1) 建表
echo '{"id":"0","method":"db.migrate","params":{"dbPath":"'$DB'"}}' | ../.venv/bin/python -m app

# 2) 建档案
PID=$(echo '{"id":"1","method":"profile.save","params":{"dbPath":"'$DB'","profile":{"name":"p1"}}}' \
  | ../.venv/bin/python -m app | tail -1 \
  | ../.venv/bin/python -c "import json,sys;print(json.load(sys.stdin)['data']['profile']['id'])")

# 3) 入库（会先打 3 条 progress 事件，再打最终响应）
echo '{"id":"2","method":"doc.ingest","params":{"dbPath":"'$DB'","profileId":"'$PID'","kind":"resume","path":"'$PDF'"}}' \
  | ../.venv/bin/python -m app

# 4) 检索
echo '{"id":"3","method":"retrieval.search","params":{"dbPath":"'$DB'","profileId":"'$PID'","query":"Redis 缓存","topK":6}}' \
  | ../.venv/bin/python -m app
```

### 进度事件

`doc.ingest` 是会跑几秒的长任务，过程中推送中间事件（与最终响应同 id）：

```json
{"id":"2","event":"progress","progress":{"status":"parsing","percent":0.05}}
{"id":"2","event":"progress","progress":{"status":"chunking","percent":0.35}}
{"id":"2","event":"progress","progress":{"status":"indexing","percent":0.7}}
{"id":"2","ok":true,"data":{"documentId":"...","chunkCount":1,"qaCount":0,"charCount":273}}
```

**注意**：`db.migrate` 必须先跑一次，否则所有表操作都会 `no such table`。
Node 侧启动顺序应该是 `ping` → `db.migrate` → 其它。

## 目录

```
app/
├── __main__.py            stdin 循环 + stdout 保护（print 被重定向到 stderr）
│
├── core/                  运行外壳 —— 与业务无关
│   ├── protocol.py        信封 + 方法注册表 + dispatch + 进度事件
│   ├── errors.py          ErrorCode 枚举 + 异常体系
│   ├── logging.py         结构化日志（JSON Lines，只写 stderr）
│   └── config.py          运行时配置（路径由 Node 传入，不猜）
│
├── store/                 数据层 —— SQLite 唯一写者
│   ├── connection.py      怎么连上（connect / now_iso / 3 个 PRAGMA）
│   ├── migrate.py         表怎么建（user_version 迁移引擎）
│   ├── introspect.py      库里有啥（表名/索引/完整性自检）
│   └── schema/
│       └── 001_init.sql   9 张表，见 docs/architecture/data-models.md §3
│
├── ingest/                业务域：写入期
│   ├── parser.py          pdf / docx / md / txt → 纯文本
│   ├── chunker.py         段落 → 句子 → 硬切，带 overlap
│   └── qa.py              题目-答案对解析
│
├── retrieval/             业务域：查询期
│   ├── tokenize.py        jieba + 停用词 + 英文词
│   └── bm25.py            k1=1.2 b=0.75
│
└── scoring/               业务域：评估期
    └── evidence.py        证据校验（纯函数）

分层速记：
    core/      「怎么跑」      运行外壳，不含业务
    store/     「存哪里」      SQLite 读写
    ingest/    「怎么进」      文件 → 切片
    retrieval/ 「怎么查」      query → 排序
    scoring/   「怎么判」      LLM 输出 → 有效/作废
```

## 加一个新方法

只改一处：

```python
# app/core/protocol.py
from .config import RuntimeConfig
from .errors import BadParams
from ..store import connect, migrate

@method("doc.ingest")
def _doc_ingest(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)   # 校验 dbPath
    path = params.get("path")
    if not path:
        raise BadParams("缺少 path")
    ...
    return {"documentId": doc_id, "chunkCount": n}
```

`__main__.py` 不用动。

## 五条铁律

1. **stdout 只准出现协议 JSON。** 调试用 `app.core.logging`，它只写 stderr。
2. **路径一律由 Node 传入。** 打包后 `__file__` 会变，硬编码必炸。
3. **不抛裸 Exception。** 业务异常继承 `EngineError`，dispatch 才能给出正确 code。
4. **core/ 不写业务。** 它只回答「怎么跑」；一旦 import 了 `ingest`/`retrieval`/`scoring`，说明分层漏了。
5. **业务包不直连 sqlite3。** 一律走 `app.store`；只有 store/ 能出现 SQL。

## 中文为什么会乱码

`json.dumps(..., ensure_ascii=False)`。默认 `ensure_ascii=True` 会把中文转成
`\u4e2d\u6587`，Node 侧虽然能解析，但日志里没法看。
