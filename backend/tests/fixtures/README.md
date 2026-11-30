# tests/fixtures

跨语言共用的测试数据。

## normalize_cases.json（待建）

`docs/05-检索与评分契约.md` §2 要求 TS 与 Python **用同一组 fixture 锁定归一化规则**。
两边各写一份实现，但测试读同一个文件 —— 这才是真锁定。

预期结构：

```json
[
  {"in": "我把 RT 从 800ms 降到 120ms。", "out": "我把rt从800ms降到120ms"},
  {"in": "索引优化，效果明显！", "out": "索引优化效果明显"}
]
```

消费者：

- Python: `backend/tests/test_normalize.py`
- TS: `src/shared/text.ts` 的单测

## 其他

真实用户文档**不要**放这里（`.gitignore` 已排除 `tests/fixtures/private/`）。
测试用小语料自己造，不要拿真实简历当 fixture（`docs/08` T0C 的提醒）。
