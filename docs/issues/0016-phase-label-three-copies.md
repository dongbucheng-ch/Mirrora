# 0016 · `PHASE_LABEL` 三份副本，内容互不相同

- 严重度：低
- 状态：待修
- 证据：`src/main/llm/prompts.ts:3`、`src/main/interview/runner.ts:509`、`src/renderer/src/types.ts:18`

## 现象

同一个 `Phase` 在三层各有一份中文映射，**值不一致**：

| Phase | `prompts.ts` | `runner.ts` | `renderer/types.ts` |
|---|---|---|---|
| `intro` | 自我介绍 | 自我介绍 | 自我介绍 |
| `resume_deep` | 简历项目深挖 | 项目经历 具体做了什么 难点 | 简历深挖 |
| `jd_skill` | 岗位能力考察 | 岗位要求 技术能力 | 岗位能力 |
| `behavior` | 行为与协作 | 团队协作 冲突 失败经历 | 行为协作 |
| `closing` | 候选人反问 | 你有什么想问的 | 候选人反问 |

另有一份死代码：`src/main/interview/questions.ts:224` 的 `phaseLabel()`，全仓无 import。

## 影响

- **标题栏显示的阶段名与 LLM 收到的阶段名不同**：用户看到「简历深挖」，模型收到「简历项目深挖」。
- `runner.ts` 那份用于拼检索 query（`src/main/interview/runner.ts:357-358`），它包含关键词（"具体做了什么 难点"），这是**有意的差异**。
- 但三份的意图差异**没有任何文档记录**——`7f4654c` 删掉注释后就丢失了。下一个人看到三份不同的标签，很可能误判为 bug 并统一掉，那会降低检索质量。

## 这不是"重复定义"级别的噪音

`Phase` 的 key 由联合类型约束，漏改会编译报错。真正的问题是 value 的语义差异没有记录。

## 修复方向

1. 删除 `src/main/interview/questions.ts:224` 的死代码 `phaseLabel`。
2. 写一条 ADR 说明三份的用途差异（LLM prompt 阶段名 / 检索 query 关键词 / UI 文案），
   并注明"不要合并"。
3. 可选：把三份改名为语义明确的名字，如 `PHASE_LABEL_PROMPT` / `PHASE_QUERY_HINT` / `PHASE_LABEL_UI`。
