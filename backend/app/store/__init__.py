"""数据层门面。

原来集中在 app/db.py（227 行）的三类职责，现按关注点拆开：

    connection.py   怎么连上（connect / now_iso / PRAGMA）
    migrate.py      表怎么建（migrate / current_version / _discover）
    introspect.py   库里有啥（table_names / index_names / check_integrity）

这里 re-export 常用符号，外部一律 "from app.store import ..."。
不存在 app.db —— 它已按关注点拆完并删除，不要再建同名转发层。
"""

from .connection import connect, now_iso
from .introspect import check_integrity, index_names, table_names
from .migrate import MIGRATIONS_DIR, current_version, migrate, migrations_dir

__all__ = [
    "connect",
    "now_iso",
    "current_version",
    "migrate",
    "migrations_dir",
    "MIGRATIONS_DIR",
    "table_names",
    "index_names",
    "check_integrity",
]
