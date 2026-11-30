"""异常体系与错误码。

为什么要这一层：
  错误码是**跨语言契约**（Node 侧按字符串分支），
  散落在代码里的字符串字面量会拼错 —— 而且拼错不会报错，
  只会让前端收到一个不认识的 code，静默走 default 分支。

用 StrEnum 之后：
  - 拼错 → AttributeError，立刻暴露
  - 与 docs/03 §3.5 的约定一一对应
  - dispatch 里一个 except EngineError 就能分类处理
"""

from __future__ import annotations

from enum import StrEnum


class ErrorCode(StrEnum):
    """与 docs/03 §3.5 的 引擎错误码完全对应。"""

    BAD_PARAMS = "BAD_PARAMS"
    UNKNOWN_METHOD = "UNKNOWN_METHOD"
    PARSE_FAILED = "PARSE_FAILED"
    NOT_FOUND = "NOT_FOUND"
    DB_LOCKED = "DB_LOCKED"
    INTERNAL = "INTERNAL"


class EngineError(Exception):
    """所有可预期的业务异常基类。

    dispatch() 捕获它 → 转成 {ok:false, error:{code, message}} 信封。
    未捕获的其他异常统一转 INTERNAL，并打印堆栈到 stderr。
    """

    code: ErrorCode = ErrorCode.INTERNAL

    def __init__(self, message: str, *, code: ErrorCode | None = None) -> None:
        super().__init__(message)
        if code is not None:
            self.code = code

    @property
    def message(self) -> str:
        return str(self)


# ---------------- 具体异常 ----------------
# 每个都可直接 raise，不用手动传 code。


class BadParams(EngineError):
    code = ErrorCode.BAD_PARAMS


class NotFound(EngineError):
    code = ErrorCode.NOT_FOUND


class ParseFailed(EngineError):
    """PDF 无文字层、加密、编码无法识别等。"""

    code = ErrorCode.PARSE_FAILED


class DbLocked(EngineError):
    """SQLite 并发写冲突。Node 侧会按 50/150/400ms 重试。"""

    code = ErrorCode.DB_LOCKED
