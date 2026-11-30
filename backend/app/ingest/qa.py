"""题库解析：从 qa 类文档抽出题目-答案对。

TODO(T07): 未实现。
契约：docs/08-开发任务拆解.md T07

q 类型文档的输入形态待定（md 的 Q:/A: 标记？还是别的），
产出写入 qa_items 表（question / answer / tags）。

注意：qa_items 有两个消费者 —— BM25 检索、评分基准（docs/05 §5 降级链）。
"""
