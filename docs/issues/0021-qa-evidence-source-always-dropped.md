# 0021 · `source=qa` 的证据必定被丢弃，题库基准不可用

- 严重度：高
- 状态：**已修**（2026-12-02，Ticket 35）
- 证据：`backend/app/scoring/evidence.py:114-119`、`src/main/ipc/interview.ts:68`

## 现象

证据校验对 `source=qa` 的分支要求传入 `qaAnswer`：

```python
if source == "qa":
    if not norm_qa:
        return "本题未命中题库，无法使用 source=qa 的证据"
    if norm_quote not in norm_qa:
        return "题库答案中找不到该引用"
    return None
```

而 `qaAnswer` 的唯一来源是 `matchQa`，它在 `ipc/interview.ts:68` 被写死为 `undefined`。所以 `qaAnswer` 恒为 null，**任何 `source=qa` 的证据都会被判为「未命中题库」并丢弃**。

本机实测（同一 quote、同一 baseChunks，只改 source 名）：

```
source=qa     -> dropped: [{"quote": "布隆过滤器", "reason": "本题未命中题库，无法使用 source=qa 的证据"}]
source=resume -> dropped: []
```

## 违反的裁定

- ADR-0023 决策 4：「O-04/T5 后，`source=qa` 的证据基准是 qa chunks，不再是 `qaAnswer`」
- ADR-0025 决策 13：「`source=qa` 校验 `qaChunks`，不再用 `qaAnswer`」

两条 ADR 都已裁定要改，实现未跟进。

## 影响

- 评分 Prompt 明确允许模型引用 `source=qa`（`prompts.ts:153`），模型会照做，然后证据被丢弃。
- 被丢弃的证据可能让该维度「一条有效证据都没有」，按 ADR-0009 规则 1/4 该维度作废；accuracy 与 structure 都作废时整题 `scoring_failed`，不计总分。
- 用户看到的是「题库明明导入了，评分却说没有基准」。

## 修复方向

1. `evidence.py` 的 `qa` 分支改为：在 `base_chunks` 中筛 `kind='qa'` 的片段，检查 quote 是否为其中之一的子串。
2. `evidence.validate` 的 `baseChunks` 契约从 `{id, text}` 扩为 `{id, kind?, text}`；Node 侧 `chunksByTurn` 保留 `kind`（见 0020）。
3. `qaAnswer` 参数在过渡期保留但不再参与判定，之后删除。
4. 补测试：qa 片段命中时 `source=qa` 通过；baseChunks 无 qa 片段时仍拒绝。

## 注意

修好后 `source=qa` 从「永远失败」变成「可以成功」，**会改变评分结果**。按 ADR-0023 决策 5（旧评分旧行不换算、不改写），只对新会话生效，不重算历史。

## 修复

`evidence.py` 的 `source == "qa"` 改用 `baseChunks` 中 `kind='qa'` 的片段做子串校验；只有完全没有 qa 片段时才拒绝，理由改为「本题没有题库基准」。`qaAnswer` 参数保留但不再参与判定，`qaByTurn` 与 `matchQa` 已删除。

## 关联

- ADR-0009 规则 1/3/4、ADR-0023 决策 4、ADR-0025 决策 13
- 记录：`docs/records/qa-material-design.md` §1.2 B-3、§5.4
- 设计票：Ticket 24（本设计）；实现票待 Ticket 24 审批后另立
