# 0018 · 向导选择的 preset 与提示词强度不会生效

- 严重度：中
- 状态：待修
- 证据：`src/renderer/src/stores/sessions.ts:5-28`（`toSession`）、
  `src/renderer/src/pages/InterviewPage.vue`（`followupLevel: 'standard'` 硬编码）

## 现象

向导第 2 步让用户选「面试长度」（quick 8 题 / standard 15 题）和「追问强度」
（gentle / standard / pressure），第 3 步还会把它们显示在汇总里。但这两个选择**都不生效**：

| 选择 | 落点 | 实际 |
|---|---|---|
| `preset` | 传给 `createSession({ preset })` | `createSession` 只把 name/role 传给 `createProfile`，preset 被丢弃；返回的会话由 `toSession()` 构造，其中 `preset` 硬编码为 `'quick'` |
| `followup` | 只存在向导本地状态 | 从未传给任何地方 |

`InterviewPage.vue` 启动会话时又硬编码了 `followupLevel: 'standard'`，与向导选择无关。

## 影响

- 用户选「标准 15 题」，实际仍跑 8 题。
- 用户选「压力追问」，实际强度恒为 standard（且 `followupEnabled` 默认关闭，追问本身不触发）。
- 三个选择器是**纯装饰**——这是"UI 承诺了做不到的事"。

## 为什么 Slice 7 没顺手修

`preset` 要持久化，需要动数据模型（`profiles` 表目前只有 `name` / `target_role`），
属于 shared schema 变更；`followupLevel` 要生效，需要 `InterviewPage` 从会话读取而非硬编码。
两者都超出"拆分模块"的范围。

## 修复方向

1. `profiles` 增加 `preset` 列（新迁移文件，不改 `001_init.sql`），`toSession` 读它。
2. `followupLevel` 同样落库，或在会话启动时由向导传入并透传到 `session:start`。
3. `InterviewPage` 删除硬编码，改读 `props.session`。

在此之前，若不打算修，应把这两个选择器从 UI 移除——保留会误导用户。
