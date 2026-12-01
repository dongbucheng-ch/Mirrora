
from __future__ import annotations

import pytest

from app import registry  # noqa: F401 —— 副作用：注册所有业务 handler
from app.retrieval.tokenize import warmup


@pytest.fixture(scope="session", autouse=True)
def _warm_jieba() -> None:
    warmup()
