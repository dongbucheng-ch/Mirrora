from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from ..core.config import RuntimeConfig
from ..core.errors import BadParams
from .service import ingest_file
from .walker import PathOutsideRoot, collect_files


@dataclass
class FolderIngestResult:
    imported: list[dict] = field(default_factory=list)
    failed: list[dict] = field(default_factory=list)


def ingest_folder(
    cfg: RuntimeConfig,
    *,
    profile_id: str,
    kind: str,
    path: Path,
    workspace_id: str | None = None,
) -> FolderIngestResult:
    if not path.is_dir():
        raise BadParams(f"不是目录: {path}")

    result = FolderIngestResult()
    for file_path, relative in collect_files(path):
        try:
            one = ingest_file(
                cfg,
                profile_id=profile_id,
                workspace_id=workspace_id,
                kind=kind,
                path=file_path,
                source_path=relative,
            )
        except PathOutsideRoot as exc:
            result.failed.append({"path": relative, "reason": str(exc)})
            continue
        except Exception as exc:  # noqa: BLE001
            result.failed.append({"path": relative, "reason": str(exc)})
            continue
        result.imported.append(
            {
                "path": relative,
                "documentId": one.document_id,
                "chunkCount": one.chunk_count,
                "charCount": one.char_count,
                "qaCount": one.qa_count,
                "questionCount": one.question_count,
                "emptyAnswerCount": one.empty_answer_count,
                "duplicateCount": one.duplicate_count,
                "warnings": list(one.warnings),
            }
        )
    return result
