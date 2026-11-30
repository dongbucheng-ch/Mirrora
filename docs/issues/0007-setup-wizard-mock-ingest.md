# 0007 · 引导向导为模拟入库

- 严重度：中
- 状态：待修
- 证据：`src/renderer/src/pages/SetupWizard.vue:43-58`（`simulate()` 用 setInterval 伪造进度）

## 现象

`addFiles()` 不调用 `window.api.pickFiles()`，直接按预设文件名（`字节-后端开发-JD.pdf` 等）
生成虚拟记录；`simulate()` 用 `setInterval` 递增进度条，从未真正入库。文件大小亦为
`120000 + Math.random() * 800000`。

界面上「资料已上传」是假的，后续面试拿不到任何资料。

## 修复方向

接入 `pickFiles` + `ingestDocuments`（参照 `RagPage.vue`），进度改为订阅 `doc:progress`。
真实实现后 `stores/sessions.ts` 的 `bumpDoc()` 兼容层可一并删除（见 ADR-0012 后果）。
