# 24: 问答材料能力 Design 收口

**What to build:** 一份可执行的问答材料设计：定义归属、导入格式、解析规则、存储结构、检索方式、生成使用方式。**本票只产出设计，不写实现代码。**

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 定义导入格式：「用户友好的 Markdown」具体结构（Q/A 如何标记、多题如何分隔、答案多段如何处理）
- [ ] 定义解析规则：一题一条还是允许一题多答；解析失败如何报告到文件级
- [ ] 定义存储：写入 `qa_items` 还是新表；与 `documents`/`chunks` 的关系；是否参与 FTS 检索
- [ ] 定义检索与生成使用：出题时如何匹配问答材料（`matchQa` 的输入输出）；命中的问答如何进入 Prompt
- [ ] 定义评分用途：问答材料是否作为证据校验的 `qaAnswer` 来源（当前 `matchQa` 未定义，`qaAnswer` 恒 null）
- [ ] 明确归属：问答材料归属 Workspace，不引入 Profile 业务主线
- [ ] 说明当前 `ingest/qa.py` 为空文件、`qa_count` 写死 0 的现状与目标的逐条差距
- [ ] 设计文档用简体中文，标注 DRAFT，交用户审批后才另立实现票

**SPEC:** U-UI-11、U-UI-16、DG-UI-10、DG-UI-13
**非目标:** 不写代码；不改 Schema；不设计前端页面细节；不引入新依赖；不建实现票
**验证:** 设计文档通过用户审阅；与 `backend/app/ingest/qa.py` 现状逐条对应
**回滚:** 无代码改动，无需回滚
**规模:** 0.5d，1 份设计文档
