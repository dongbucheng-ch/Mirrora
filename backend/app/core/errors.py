
from __future__ import annotations

from enum import StrEnum


class ErrorCode(StrEnum):

    BAD_PARAMS = "BAD_PARAMS"
    UNKNOWN_METHOD = "UNKNOWN_METHOD"
    PARSE_FAILED = "PARSE_FAILED"
    NOT_FOUND = "NOT_FOUND"
    DB_LOCKED = "DB_LOCKED"
    CONFLICT = "CONFLICT"
    INTERNAL = "INTERNAL"


class EngineError(Exception):

    code: ErrorCode = ErrorCode.INTERNAL

    def __init__(self, message: str, *, code: ErrorCode | None = None) -> None:
        super().__init__(message)
        if code is not None:
            self.code = code

    @property
    def message(self) -> str:
        return str(self)




class BadParams(EngineError):
    code = ErrorCode.BAD_PARAMS


class NotFound(EngineError):
    code = ErrorCode.NOT_FOUND


class ParseFailed(EngineError):

    code = ErrorCode.PARSE_FAILED


class DbLocked(EngineError):

    code = ErrorCode.DB_LOCKED


class Conflict(EngineError):

    code = ErrorCode.CONFLICT
