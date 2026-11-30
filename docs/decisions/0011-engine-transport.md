# ADR-0011 · Node ↔ Python 引擎传输：解析顺序、spawn 判据与崩溃语义

- 状态：已采纳
- 日期：2026-11-30
- 代码：`src/main/engine/{client,paths,doc,profile}.ts`、`backend/app/core/protocol.py`、`backend/app/__main__.py`

## 决策

### D1 协议为 stdio JSON Lines，stdout 只允许协议 JSON

任何 `print()` 都会破坏管道。启动时把 `sys.stdout` 重定向到 stderr，降低「误用 print
调试」的成本；协议层通过注入的 writer 写 stdout，便于单测收集。

stdin 关闭 = 父进程退出，正常收工；父进程消失时 `os._exit` 跳过清理（管道已断）。

### D2 行缓冲与 id 分发

一个 JSON 可能被切成多次 `data` 事件，必须自行拼行；并发请求各等各的 id。
长任务的中间事件与最终响应同 id，靠有无 `event` 字段区分。

### D3 spawn 判据是「产物是否存在」，不是 `app.isPackaged`

`npm run dev` 通过 `ELECTRON_EXEC_PATH` 启动 `.dev-app/mirrora.app`，Electron 认为
`isPackaged === true`。若据此找 `Resources/mirrora-engine`，开发期该文件不存在，引擎
永远起不来。正确判据：PyInstaller 产物存在 → 用它；否则退回 `python -m app`。
`MIRRORA_ENGINE_PATH` 可强制指定。

`findRepoRoot()` 从 `app.getAppPath()` 向上最多 8 层找含 `backend/` 与 `.venv/` 的目录——
`.dev-app` 下的 app.asar 里没有这些。

### D4 崩溃不静默重放

进程退出时所有 pending 请求以 `INTERNAL` 失败返回，最多自动重启 3 次（间隔 200 ms）。
**绝不静默重放**：入库重放会造重复数据。

超时：默认 30 s，入库等长任务 300 s。

### D5 参数校验不能写 `req.get("params") or {}`

`[]` 是 falsy，会被当成 `{}` 从而绕过类型检查，结果是「传了非法参数却执行成功」。

### D6 错误分类

| 异常 | 归码 | 理由 |
|---|---|---|
| `EngineError` | 自身 code | 可预期业务异常，不打堆栈 |
| `ValueError` | `BAD_PARAMS` | 配置/参数校验失败（如 dbPath 非绝对路径）属客户端问题 |
| `TypeError` | `INTERNAL` + 日志 | 参数与实现不匹配通常是调用方与实现脱节，属 bug |
| 其它 | `INTERNAL` | 完整堆栈写 stderr，客户端只拿可读消息 |

### D7 dbPath 由 Node 传入，Python 不许自己猜

引擎每个方法都需 dbPath，且强制绝对路径。若各调用点自行拼接，迟早出现两个路径。
位置为 `app.getPath('userData')`：打包后 `__dirname` / `getAppPath()` 可能指向只读的
asar 内部，而 SQLite 需要可写 WAL 目录。

### D8 启动自检顺序

`ping` → `db.migrate` → 就绪。顺序不能反：确认进程活着，再确认表结构。migrate 失败
不阻塞 UI（用户可进设置页看错误），但必须打日志——引擎方法均假设表已存在，Python
侧不自动建表。

### D9 契约类型手写维护

TS 无法读取 Python，`src/shared/engine.ts` 的方法清单靠手写；启动时调
`method_manifest` 对比，不一致则告警。新增方法需两边同时加。

## 后果

- 见 `docs/issues/0005`（`docs/03` 等失效引用）与 `docs/issues/0006`（方法清单校验落地情况）。
