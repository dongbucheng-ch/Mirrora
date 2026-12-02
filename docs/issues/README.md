# 本地缺陷清单

`mirrora` 无远端仓库、无 issue tracker（见 `docs/process/playbook.md` §2.6），
因此缺陷以本地文件记录。编号递增，不复用。

来源：2026-11-30 注释清扫时识别出的「Excuse 类注释」——注释声称某问题已处理，
代码实际未处理或处理不当。注释已按 ADR-0003 删除，缺陷记录在此。

| 编号 | 标题 | 严重度 | 状态 |
|---|---|---|---|
| [0001](0001-asr-relay-callback-overwritten.md) | `asr.start()` 二次调用覆盖中继回调 | 高 | **已修**（2026-12-01） |
| [0002](0002-tts-hardcoded-absolute-paths.md) | TTS 硬编码本机绝对路径 | 高 | **已修**（2026-12-01） |
| [0003](0003-dead-blocking-score-branch.md) | 阻塞式评分分支为死代码 | 低 | **已修**（Slice 4） |
| [0004](0004-qa-parser-unimplemented.md) | 题库（`qa`）解析未实现 | 中 | 待修 |
| [0005](0005-stale-doc-references.md) | 注释大量引用不存在的文档 | 中 | **已清除**（`7f4654c`） |
| [0006](0006-method-manifest-not-enforced.md) | 引擎方法清单自检未落地 | 中 | **已修**（Slice 5） |
| [0007](0007-setup-wizard-mock-ingest.md) | 引导向导为模拟入库 | 中 | **已修**（2026-12-01） |
| [0008](0008-tts-dev-flag-wrong.md) | `tts.ts` 自定 `IS_DEV` 判据错误 | 高 | **已修**（2026-12-01） |
| [0009](0009-migrations-dir-alias.md) | `MIGRATIONS_DIR` 兼容别名长期保留 | 低 | 待确认 |
| [0010](0010-rag-upload-kind-hardcoded.md) | RAG 页入库类型固定为 resume | 中 | 待修 |
| [0011](0011-ptt-level-simulated.md) | PTT 电平为随机模拟 | 低 | 待修 |
| [0012](0012-pypinyin-undeclared-dependency.md) | `pypinyin` 未声明依赖 | 中 | **已修**（Slice 1） |
| [0013](0013-preload-dts-hand-maintained.md) | `preload/index.d.ts` 手工维护，与实现无类型绑定 | 中 | **已修**（2026-12-01） |
| [0014](0014-skip-leaves-session-stuck.md) | `SKIP` 推进到 `scoring` 后无人推出 | 中 | 待修 |
| [0015](0015-followup-score-param-unreachable.md) | `decideFollowup` 的 `score` 参数永远为 null | 低 | 待修 |
| [0016](0016-phase-label-three-copies.md) | `PHASE_LABEL` 三份副本内容不一致 | 低 | 待修 |
| [0017](0017-error-code-tables-unaudited.md) | 错误码两张表无强制映射，`LlmError` 产出表外码 | 中 | 待修 |
| [0018](0018-preset-followup-selection-dropped.md) | 向导选择的 preset / 追问强度不会生效 | 中 | 待修 |
| [0019](0019-retrieval-routes-are-identical.md) | 两路检索是同一条路跑两遍，RRF 融合没有发生 | 中 | 待修 |
| [0020](0020-chunks-by-turn-drops-kind.md) | `chunksByTurn` 丢掉 `kind`，`qaHit` 永远算不出来 | 中 | **已修**（2026-12-02） |
| [0021](0021-qa-evidence-source-always-dropped.md) | `source=qa` 的证据必定被丢弃 | 高 | **已修**（2026-12-02） |
| [0022](0022-error-state-deadlock.md) | 出错状态的会话既结束不了也挡着新面试 | 高 | **已修**（2026-12-02） |
| [0023](0023-settings-footer-save-noop.md) | 设置页页脚的「保存」不写主进程 | 高 | **已修**（2026-12-02） |
