# ADR-0013 · LLM 客户端：手写 HTTP、重试边界与流式

- 状态：已采纳
- 日期：2026-11-30
- 代码：`src/main/llm/{deepseek,prompts,config-store}.ts`、`src/main/ipc/llm.ts`

## 决策

### D1 在 TS main 调用，手写而非引 SDK

流式 delta 要一路推到 renderer；重试/退避/usage 统计只应有一处实现；Python 侧不发网络请求。
接口信息量很小（一个 `POST /chat/completions` + 可选 `response_format`），引 SDK 会带来
几十 KB 与额外升级面。

### D2 模型名不硬编码

DeepSeek 改过模型名。启动或设置页「测试连接」时 `GET /models` 拉列表兜底。出题用快模型，
评分用准模型（ADR-0007 D6）。

### D3 思考模式

`thinking.type` 与 `reasoning_effort` 是 DeepSeek 扩展字段。思考模式下 `temperature` /
`presence_penalty` 不生效，故只在明确关闭思考时才带 `temperature`。`json_object` 要求提示词
出现 "json" 字样。

### D4 重试边界

只重试「可能自己好」的错误：429、5xx、超时、网络断开。401/403（Key 无效）与 400（格式错）
立即抛出。总耗时上限约 0.3 + 0.9 + 2.7 ≈ 4 s。

### D5 流式不重试

已吐出的字已被调用方拿去合成，重来会念两遍。失败交调用方决定。

按单行切 SSE 而非空行分隔：OpenAI 兼容实现的 `data` 行本身是完整 JSON，按行切更宽容
（上游少发空行也不会粘包）。心跳或半截 JSON 直接丢弃。

### D6 JSON 解析尽力而为

即使开了 `json_object`，模型偶尔仍包 ```` ```json ```` 围栏或前后加解释。依次尝试：直接 parse →
去围栏 → 截取首 `{` 到末 `}`。重试策略属调用方（评分失败要带「上次输出不合格」再问）。

### D7 Prompt 集中在 prompts.ts

Prompt 是产品逻辑不是随手拼接。约定：角色锚定、信息边界（只能依据资料）、禁止话术、
长度约束、资料用 `<ctx>` 包裹并回传 id。纯函数，便于快照测试。

不在 Node 侧截断 chunk 文本：截断应在 Python chunker 按句边界完成，否则会截出半句话导致
证据校验失败。上下文超预算时减少 topK，不砍文本。

### D8 密钥存储

`safeStorage`（macOS Keychain）加密写入 `userData/llm-key.bin`；非敏感配置明文写
`llm-config.json`。无可用 keyring 时降级为「每次启动重填」，绝不写明文（`survivesRestart`
为 false 时）。`settings:get` 永不回传 key，只回 `hasApiKey`。解密失败当作未配置。
`apiKey` 传空字符串表示「不修改」，避免把真 key 覆盖成空。

## 后果

- 渲染层设置存 `localStorage`（key `mirrora.settings.v1`），apiKey 不落 localStorage。
