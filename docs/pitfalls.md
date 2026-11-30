# 容易踩的坑

从 `AGENTS.md` 拆出。每条都有代码依据。

> 这里记录的是**跨模块、易复发**的陷阱。单个模块内部的取舍写在对应 ADR。

### 1. `npm run dev` 不能替换成 `npx electron-vite dev`

`dev` 脚本是 `dev:identity` + `env -u ELECTRON_RUN_AS_NODE ELECTRON_EXEC_PATH=$PWD/.dev-app/mirrora.app/Contents/MacOS/mirrora electron-vite dev`。

- 环境若带 `ELECTRON_RUN_AS_NODE`，Electron 会被当普通 Node 进程跑。
- 必须用 `.dev-app` bundle 启动，否则麦克风权限的 TCC 记录会错乱（`scripts/ensure-dev-app.sh` 负责重建 bundle 与签名）。
- 依据：`package.json` scripts、ADR-0014 D2。

### 2. `IS_DEV` 不能用 `app.isPackaged` 判断

`.dev-app/mirrora.app` 在 Electron 看来是已打包应用，`app.isPackaged` 为 true。直接用会导致：页面空白（走 loadFile 而非 dev server）、引擎走 PyInstaller 分支起不来、渲染层 console 转发失效。

正确判据（`src/main/env.ts:3`）：`!!process.env['ELECTRON_RENDERER_URL'] || !app.isPackaged`。

### 3. 引擎 spawn 判据是「产物是否存在」，不是 `isPackaged`

`src/main/engine/client.ts:82-92`：打包期找 `process.resourcesPath/mirrora-engine`，不存在则回退开发期 `repoRoot/.venv/bin/python -m app`。

`findRepoRoot()` 从 `app.getAppPath()` 向上找含 `backend/` 与 `.venv/` 的目录（最多 8 层）——因为 `.dev-app` 下的 app.asar 里没有这些。

### 4. Python 模块名是 `app`，不是 `mirora_sidecar` 或 `mirrora_sidecar`

真实入口：`backend/app/__main__.py`，运行 `cd backend && python -m app`。

旧文档与 `package.json` 的 `sidecar` / `sidecar:install` 脚本曾写成 `python3 -m mirrora_sidecar` 与 `python/requirements.txt`，均指向不存在的路径。

### 5. ASR 子进程：`ready` 前发音频会直接打挂进程

协议是：`init` → `status:starting` → `ready` → 才能送 `audio`。`asr-local` 对非法消息直接 throw 退出。

依据：ADR-0004 D1。

### 6. ASR 历史重放：新 session 会重放上一轮全文

Apple SpeechAnalyzer 在 `flush` 后内部时间轴不清零，新 session 会把历史文本原样重放（实测 R1 33 字、R2 55 字含前 33 字）。

处理：客户端记 `prevHistoryText`，每轮用 `sliceReplayedText()` 切前缀（`src/main/voice/asr-slice.ts`）。切完为空必须返回空串，**不能返回 raw**——那会把上一轮原文当本轮答案提交。

### 7. ASR 只发 `isFinal=false`，只等 final 会永远拿不到文本

`SpeechTranscriber.progressiveTranscription` 预设从不给 final。所以 `asr.ts` 记录最新文本（无论是否 final）+ `committedFinals` 累积，并用 LCS 相似度（阈值 0.6）判定同段重述。

### 8. TTS `start()` 必须合并回调，不能覆盖

`tts.ts` 里是 `events = { ...events, ...evts }`。曾写成 `events = evts` 且在 `if (child) return` 之后赋值，导致第二次调用（warmup）时 `onAudio` 没注册——音频一块都没离开主进程，界面「面试官不出声」。

### 9. TTS 的 `seq` 是「代」，抢话后旧代音频必须两侧都丢

`interrupt()` 把 `currentSeq` 置 -1；main 侧 `handleLine` 与渲染层 `useVoicePlayer.push()` 都校验 turnId/seq，任一侧漏掉就会听到上一句的尾巴。

### 10. 渲染层 `AudioContext` 必须先由用户手势解锁

没有用户激活时新建的 AudioContext 是 `suspended`，此时 `createBufferSource().start()` 不推进 currentTime，`onended` 也永不触发——表现为一句都不响且队列卡死。

处理：`useVoicePlayer` 有 `unlock()`，`InterviewPage` 在首次 pointerdown/keydown 时调用（once）。

### 11. 必须用 `ScriptProcessorNode`，不能用 `AudioWorklet`

渲染层 CSP 是 `script-src 'self'`，拒绝 `blob:` 与 `data:`，`AudioWorklet.addModule()` 会静默失败（getUserMedia 成功但后面全卡住）。

### 12. 录音降采样的位置必须是「跨回调累加的绝对位置」

`useRecorder.ts` 里 `resamplePos` 每块结束减本块长度。若写成每块归零，48k/16k=3 时 `pos` 停在 4095、减 4096 得 -1，下一块循环体一次都不进——`onChunk` 永不触发，ASR 一个字收不到。

### 13. 松手时要补静音、要等管线排空

`useRecorder.stop()`：先等 120ms（ScriptProcessor 缓冲 4096 帧≈85ms 还在管线里），再送残留 `sendBuf`，最后补 500ms 静音（Apple Speech 靠静音断句，实测临界 300ms）。漏任一步都会吞掉最后一个词。

### 14. `voice:asrChunk` 必须用 `ipcMain.on` 单向通道

preload 用 `ipcRenderer.send`，main 若写成 `ipcMain.handle` 会静默丢弃所有音频块（日志里一条 pushPcm 都没有）。每秒约 10 次，也不该走请求-响应。

### 15. `doc:ingest` 是串行处理的，不要并行化

`src/main/ipc/doc.ts:73-75`：并发入库会让同一 profile 的 chunks 交错写库，且进度事件无法区分属于哪个文件。

### 16. 引擎崩溃后不重放请求

`src/main/engine/client.ts:133-145`：进程退出时把所有 pending 请求以 `INTERNAL` 失败返回，最多重启 3 次。**绝不静默重放**——入库重放会造重复数据。

### 17. 证据校验必须先归一化，且用「原始转写」

`backend/app/scoring/evidence.py` 的 `normalize()` 去掉所有非单词字符并转小写，否则模型引用差一个逗号就被判编造。

若开启了 LLM 纠错，**纠错结果只用于界面展示**；证据校验始终比对原始转写，且 LLM 纠错不得改写语义（只修正同音字/错字/漏字）。依据：ADR-0009 D4。

### 18. `resources/asr-local` 与 `tts-local` 需要 `asarUnpack`

打包后必须从 `app.asar.unpacked` 下的真实路径启动，不能用 `app.getAppPath()` 拼路径。`electron-builder.yml` 的 `asarUnpack` 需要覆盖这两个资源。

### 19. 数据库迁移文件名不合规会直接报错

`backend/app/store/migrate.py`：文件名须匹配 `^(\d{3})_.+\.sql$`，版本号重复也报错。不会静默跳过——这是刻意的（避免「加了迁移却没生效」）。

### 20. 前端测试只覆盖 `machine.reduce`，渲染层组件仍然零测试

`npm test` 跑 vitest，`tests/unit/` 下有 `machine.test.ts`（31 个用例）与 `engine-contract.test.ts`。
`machine.reduce` 的全部 14 种事件都有特征测试。

但 `src/renderer/**` 的组件仍无任何测试：`InterviewPage.vue` 的 82 行事件推导、`SetupWizard.vue` 的向导流程都只能靠手点验证。

`backend/tests/` 是 9 个 pytest 文件，191 个用例。
