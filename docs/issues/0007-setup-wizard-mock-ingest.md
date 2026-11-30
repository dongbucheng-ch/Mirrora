# 0007 · 引导向导为模拟入库

- 严重度：中
- 状态：已修（2026-12-01）
- 证据：`src/renderer/src/pages/SetupWizard.vue:43-58`（`simulate()` 用 setInterval 伪造进度）

## 现象

`addFiles()` 不调用 `window.api.pickFiles()`，直接按预设文件名（`字节-后端开发-JD.pdf` 等）
生成虚拟记录；`simulate()` 用 `setInterval` 递增进度条，从未真正入库。文件大小亦为
`120000 + Math.random() * 800000`。

界面上「资料已上传」是假的，后续面试拿不到任何资料。

## 修复方向

接入 `pickFiles` + `ingestDocuments`（参照 `RagPage.vue`），进度改为订阅 `doc:progress`。
真实实现后 `stores/sessions.ts` 的 `bumpDoc()` 兼容层可一并删除（见 ADR-0012 后果）。

## 修复记录（2026-12-01）

向导第 1 步不再有模拟上传。改为：

- 读取 `stores/documents` 里当前档案的真实文档，按 JD / 简历 / 问答分组显示文件名与状态
- 主操作变成「打开资料库导入」，跳到已有的 `RagPage` 完成真实入库
- 从资料库返回时回到向导（`router.openRag()` 记录来源视图，`closeRag()` 还原），
  向导状态存在 `stores/wizard.ts`，返回后不丢失
- `canNext1` 依据真实文档：有档案、JD ≥ 1、简历 ≥ 1、全部 `status === 'ready'`

删除的代码：`addFiles()`、`simulate()`、`delFile()`、`KIND_META` 假数据池、
`PendingFile` 的本地数组、`setInterval` 进度伪造。

`PendingFile` 类型仍留在 `types.ts`，已无使用者（见 0018 的后续清理）。
