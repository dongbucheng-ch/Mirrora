# 0010 · RAG 页入库类型固定为 resume

- 严重度：中
- 状态：待修
- 证据：`src/renderer/src/pages/RagPage.vue:96-98`

## 现象

```ts
// 当前统一按 resume 入库
const res = await ingestDocuments('resume', picked.data.paths)
```

引擎支持 `jd` / `resume` / `qa` 三种 kind，界面没有选择器，所有文件都按简历入库。
后果：JD 内容进入简历语料，检索加权与「资料齐全度」（`hasJd`）判断失真。

与 0004（`qa` 未实现）相关：kind 选择器需同时覆盖 `qa`。

## 修复方向

入库前让用户选择类型（或在行上可改），按选择传 kind。
