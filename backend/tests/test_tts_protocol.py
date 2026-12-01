from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

SIDECAR = Path(__file__).resolve().parents[2] / "resources" / "tts-local" / "main.py"


@pytest.fixture(scope="module")
def sidecar():
    spec = importlib.util.spec_from_file_location("mirrora_tts_local", SIDECAR)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def test_sidecar_declares_task_cancellation(sidecar) -> None:
    source = SIDECAR.read_text(encoding="utf-8")
    assert '"cancel"' in source or "'cancel'" in source
    assert "_task_cancelled" in source


def test_task_cancel_is_per_task(sidecar) -> None:
    sidecar._cancel_tasks.clear()
    sidecar._cancel_tasks.add("s1:t1:1:0:1")
    assert sidecar._task_cancelled("s1:t1:1:0:1") is True
    assert sidecar._task_cancelled("s1:t1:1:1:1") is False


def test_missing_task_id_never_cancels(sidecar) -> None:
    sidecar._cancel_tasks.clear()
    assert sidecar._task_cancelled(None) is False
    assert sidecar._task_cancelled("") is False


def test_interrupt_clears_task_cancellations(sidecar) -> None:
    source = SIDECAR.read_text(encoding="utf-8")
    start = source.index('elif t == "interrupt"')
    block = source[start : start + 200]
    assert "_cancel_tasks.clear()" in block


def test_worker_job_carries_task_identity(sidecar) -> None:
    source = SIDECAR.read_text(encoding="utf-8")
    assert '"taskId": task_id' in source
    assert '"generation": generation' in source


def test_cancel_message_shape(sidecar) -> None:
    source = SIDECAR.read_text(encoding="utf-8")
    start = source.index('elif t == "cancel"')
    block = source[start : start + 320]
    body = json.loads('{"taskId":"s1:t1:1:0:1","generation":3}')
    assert "taskId" in block
    assert "generation" in block
    assert body["taskId"] == "s1:t1:1:0:1"
