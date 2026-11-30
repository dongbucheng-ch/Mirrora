"""pytest 全局配置。

为什么这里要 import registry：
    @method(...) 装饰器在模块被 import 时才注册。
    生产环境由 app/__main__.py import registry；
    测试环境没有 __main__，所以必须在这里补上 ——
    否则所有 handler 测试都会得到 UNKNOWN_METHOD。

这是「注册是 import 副作用」这个设计的必要代价。
替代方案（在 protocol.py 里 import 业务包）会破坏分层：
core 不该认识 ingest/retrieval/scoring。
"""

from __future__ import annotations

import pytest

# noqa: F401 —— 副作用：注册所有业务 handler
from app import registry
from app.retrieval.tokenize import warmup


@pytest.fixture(scope="session", autouse=True)
def _warm_jieba() -> None:
    """整个测试会话预热一次词典。

    不预热的话，第一个用到 tokenize 的测试会额外花 0.3–0.8 秒
    加载词典，让「性能测试」变得不可信。
    """
    warmup()
