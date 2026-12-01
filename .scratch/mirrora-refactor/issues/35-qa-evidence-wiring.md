# 35: 题库证据接线：`source=qa` 可用、`qaHit` 可算

**What to build:** 候选人导入过题库的题目，评分时模型引用题库原文不再被判为「未命中题库」；报告能正确说出这场面试有多少道题命中过题库。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `evidence.validate` 的 `source=qa` 改为校验传入的 qa 片段：quote 是任一 `kind='qa'` 基准片段的子串即通过
- [ ] baseChunks 不存在 qa 片段时，`source=qa` 仍被拒绝，理由说明「本题没有题库基准」
- [ ] `evidence.validate` 的 `baseChunks` 契约扩大为携带 `kind`；Node 侧与引擎侧同批同步
- [ ] 会话运行期保存的每题检索片段保留 `kind`，`qaHit` 判定不再依赖被丢弃的字段
- [ ] 命中题库的题，评分 Prompt 渲染题库基准段；未命中的题沿用 JD/简历基准
- [ ] 删除写死的 `matchQa: undefined` 与 `qaItemId` 赋值路径，死接口不再被保留成「以后接」的样子
- [ ] `qaAnswer` 参数在过渡期保留但不再参与判定，并标注弃用
- [ ] 历史会话不重算、不改写：本片只影响新产生的评分
- [ ] 契约测试覆盖 `baseChunks` 新增字段；两个缺陷记录（0020、0021）在完成后标注已修

**SPEC:** ADR-0033 决策 3/4、ADR-0023 决策 4/5、ADR-0025 决策 13、`docs/issues/0020`、`docs/issues/0021`
**非目标:** 不改 `turns` 表、不加 `qa_hit` 列（留给 36）；不改覆盖统计口径；不重算历史评分；不修双路检索（issue 0019）；不改前端
**验证:** `npm test -- evidence scorer`；`cd backend && ../.venv/bin/python -m pytest -q tests/test_evidence.py`；`npm run check:engine-contract`；`npm run typecheck`；手工：导入题库后跑一场，评分证据里出现 `source=qa` 且不被丢弃
**回滚:** `git revert` 本片；`source=qa` 回到永远失败，评分行为回到现状
**规模:** 1d，约 6 文件
