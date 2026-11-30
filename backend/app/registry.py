"""把各业务包的 handler 汇总注册。

为什么需要这个文件：
    @method(...) 装饰器在模块被 import 时执行注册。
    core/protocol.py 不认识任何业务包（不 import ingest/retrieval/scoring），
    所以必须有一个地方主动 import 它们 —— 就是这里。

    这样做保持了分层：core 只负责分发，谁注册了什么由业务包自己决定，
    registry 只做「把它们都拉进来」这一件事。

新增业务包时：
    1. 在对应包里写 @method(...)
    2. 在这里加一行 import
    3. src/shared/engine.ts 的 EngineMethods 加类型
"""

from __future__ import annotations

# 每个 import 都有副作用（注册方法），所以 noqa 掉"未使用"警告
from .ingest import handlers as _ingest_handlers  # noqa: F401
from .retrieval import handlers as _retrieval_handlers  # noqa: F401
from .retrieval import handlers_text as _text_handlers  # noqa: F401
from .scoring import handlers as _scoring_handlers  # noqa: F401
from .store import handlers_profile as _profile_handlers  # noqa: F401
from .core import protocol as _protocol  # noqa: F401

__all__: list[str] = []
