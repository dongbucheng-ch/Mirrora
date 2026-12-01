from __future__ import annotations

from app.ingest.qa import normalize_question, parse_qa_markdown


def test_leaf_headings_become_questions() -> None:
    md = """# Redis 题库

## 缓存击穿怎么办？

用互斥锁。

## 缓存穿透怎么办？

布隆过滤器。
"""
    r = parse_qa_markdown(md)
    assert r.question_count == 2
    assert r.questions == ["缓存击穿怎么办？", "缓存穿透怎么办？"]
    assert r.empty_answer_count == 0
    assert r.duplicate_count == 0


def test_parent_headings_are_categories_not_questions() -> None:
    md = """# 分类

## 子分类

### 真正的问题

答案。
"""
    r = parse_qa_markdown(md)
    assert r.question_count == 1
    assert r.questions == ["真正的问题"]


def test_empty_answer_is_counted_but_does_not_block() -> None:
    md = """## 有答案的题

答案在这里。

## 没写答案的题

## 另一道题

也有答案。
"""
    r = parse_qa_markdown(md)
    assert r.question_count == 3
    assert r.empty_answer_count == 1


def test_duplicate_questions_are_counted_after_normalisation() -> None:
    md = """## Redis 缓存击穿

答案一。

##   redis   缓存击穿

答案二。
"""
    r = parse_qa_markdown(md)
    assert r.duplicate_count == 1
    assert r.question_count == 2
    assert r.questions == ["Redis 缓存击穿"]
    assert any("重复" in w for w in r.warnings)


def test_file_without_headings_gets_a_warning() -> None:
    r = parse_qa_markdown("Q: 问题一\nA: 答案一\n\nQ: 问题二\nA: 答案二\n")
    assert r.question_count == 0
    assert any("未检测到标题" in w for w in r.warnings)


def test_headings_inside_code_fences_are_ignored() -> None:
    md = """## 真问题

```bash
## 这不是标题
```

答案。
"""
    r = parse_qa_markdown(md)
    assert r.question_count == 1


def test_question_prefixes_are_stripped() -> None:
    assert normalize_question("1. 缓存击穿怎么办") == "缓存击穿怎么办"
    assert normalize_question("问题：缓存穿透") == "缓存穿透"
    assert normalize_question("Q: 什么是索引") == "什么是索引"
    assert normalize_question("问：事务隔离级别") == "事务隔离级别"
    assert normalize_question("缓存雪崩怎么办？") == "缓存雪崩怎么办？"


def test_empty_file_reports_a_warning() -> None:
    r = parse_qa_markdown("   \n\n")
    assert r.question_count == 0
    assert r.warnings


def test_single_question_file_is_treated_like_a_multi_question_one() -> None:
    single = parse_qa_markdown("## 只有一个问题\n\n答案。\n")
    assert single.question_count == 1
    assert single.questions == ["只有一个问题"]
