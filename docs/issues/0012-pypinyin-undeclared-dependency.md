# 0012 · pypinyin 未声明依赖

- 严重度：中
- 状态：已修（2026-11-30，Slice 1）
- 证据：`backend/requirements.txt:16`、`backend/pyproject.toml` 的 `dependencies`

## 现象

代码直接导入 pypinyin：

```python
from pypinyin import lazy_pinyin
```

但 `backend/requirements.txt`、`backend/pyproject.toml`、`backend/uv.lock` 三份依赖清单均未声明。
开发机 `.venv` 内恰好装有 0.55.0，所以本地不报错。

## 影响

干净环境（CI、新机器、打包产物）安装 `requirements.txt` 后，任何走到 `text.postprocess`
的调用都会抛 `ModuleNotFoundError: No module named 'pypinyin'`。

当前没有测试覆盖 textfix，所以测试套件不会暴露它——这是「测试盲区掩盖依赖缺陷」的实例。

## 修复

- `backend/requirements.txt` 增加 `pypinyin==0.55.0`
- `backend/pyproject.toml` 的 `dependencies` 增加 `pypinyin>=0.55,<0.56`

验证：干净 venv 装 `requirements.txt` 后，`Lexicon.from_texts()` 可正常构建。
