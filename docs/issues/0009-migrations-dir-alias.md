# 0009 · `MIGRATIONS_DIR` 兼容别名长期保留

- 严重度：低
- 状态：待确认
- 证据：`backend/app/store/migrate.py:39-40`、`backend/app/store/__init__.py:15`、
  `backend/tests/test_db.py:15,116-117`

## 现象

`MIGRATIONS_DIR` 是旧名 `db.py` 时代的兼容别名，当前唯一消费者是 `test_db.py` 与门面 re-export。
原注释称「测试与 db.py 曾用 MIGRATIONS_DIR」，但 `db.py` 已删除（ADR-0015 D6）。

## 修复方向

把测试改用 `migrations_dir()`，删除别名与 re-export。或明确保留理由（如需外部脚本引用）并写入 ADR-0015。
