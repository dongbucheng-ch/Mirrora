# 0002 · TTS 硬编码本机绝对路径

- 严重度：高
- 状态：已修（2026-12-01）
- 证据：修复前 `src/main/voice/tts.ts:54`、`:214`、`:219`

## 现象

```ts
'/Users/dongbucheng/workspace/open-source/GPT-SoVITS'
'/Users/dongbucheng/workspace/open-source/cosyvoice-venv/bin/python'
'/Users/dongbucheng/workspace/open-source/GPT-SoVITS/.venv-local/bin/python'
```

均为作者本机路径。其他机器上 TTS 无法启动：`spawn(python, ...)` 会因解释器不存在失败，
整条语音链路不可用（`say` 降级发生在 `resources/tts-local/main.py` 内部，进程起不来就到不了那一步）。

## 修复记录（2026-12-01）

三处硬编码全部移除，改为「环境变量优先 → 相对路径候选 → 系统解释器」的解析链。

### 1. 解释器解析（`pythonFor`）

```ts
function pythonFor(enginePref: string): string {
  const explicit = process.env['MIRRORA_TTS_PYTHON']
  if (explicit) return explicit

  const candidates: string[] = []
  const cosyEnv = process.env['MIRRORA_COSYVOICE_PYTHON']
  if (cosyEnv) candidates.push(cosyEnv)

  const ttsLocal = ttsLocalDir()
  if (ttsLocal) {
    const openSource = resolve(ttsLocal, '..', '..', '..', '..', 'open-source')
    if (enginePref.startsWith('cosy')) {
      candidates.push(join(openSource, 'cosyvoice-venv', 'bin', 'python'))
    }
    candidates.push(join(openSource, 'GPT-SoVITS', '.venv-local', 'bin', 'python'))
  }

  const found = candidates.find((c) => existsSync(c))
  return found ?? 'python3'
}
```

优先级：`MIRRORA_TTS_PYTHON` → `MIRRORA_COSYVOICE_PYTHON` → 相对 `resources/tts-local`
的四层上溯 `open-source/` 下的 venv → **`python3` 兜底**。

`python3` 兜底是安全的：`resources/tts-local/main.py` 只在 `SovitsEngine` / `CosyvoiceEngine`
的构造函数里惰性 import `torch` / `numpy`，模块顶部只用标准库。所以即使系统 python 没有
深度学习依赖，`SayEngine` 仍然可用——降级链照常工作。

### 2. Docker 模式源码目录（`dockerGsvDir`）

```ts
function dockerGsvDir(): string {
  return process.env['MIRRORA_TTS_DOCKER_GSV_DIR'] ?? ''
}
```

不再有默认值。未设置时 `start()` 抛出明确错误：

> Docker 模式需要设置 MIRRORA_TTS_DOCKER_GSV_DIR（GPT-SoVITS 源码目录）

### 3. 路径查找去重

新增 `findUp(...parts)`，`ttsScriptPath()` 与 `ttsLocalDir()` 共用，替换两处重复的
八层上溯循环。

### 验证

| 项 | 结果 |
|---|---|
| `grep '/Users/dongbucheng' src/main/voice/tts.ts` | 无匹配 |
| 相对路径解析 | `resolve(resources/tts-local, ../../../../open-source)` → `/Users/dongbucheng/workspace/open-source` |
| 本机两个 venv | `GPT-SoVITS/.venv-local/bin/python` 与 `cosyvoice-venv/bin/python` 均存在，作者环境行为不变 |
| `npm run typecheck` | 0 error |
| `npm run lint` | 0 error / 7 warning |
| `npm test` | 34 通过 |
| `pytest` | 191 通过 |

### 未覆盖的部分

解释器解析逻辑依赖 `app.getAppPath()`，无法在纯 node 测试中直接触达。已验证的是
路径数学与文件存在性，**没有跑真实的 Electron 启动**。首次在有 GUI 的环境里启动时应确认
`[tts] 就绪 engine=...` 日志。
