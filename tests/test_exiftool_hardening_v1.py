from __future__ import annotations

import json
import subprocess
from types import SimpleNamespace
from pathlib import Path

from media_manager.exiftool import read_exiftool_metadata, read_exiftool_metadata_batch, resolve_exiftool_path



def test_resolve_exiftool_path_accepts_directory_input(tmp_path: Path) -> None:
    tool_dir = tmp_path / "tools"
    tool_dir.mkdir()
    candidate = tool_dir / "exiftool(-k).exe"
    candidate.write_text("stub", encoding="utf-8")

    resolved = resolve_exiftool_path(tool_dir)

    assert resolved == candidate



def test_read_exiftool_metadata_reports_timeout(monkeypatch, tmp_path: Path) -> None:
    media_file = tmp_path / "photo.jpg"
    media_file.write_bytes(b"jpg")
    tool = tmp_path / "exiftool.exe"
    tool.write_text("stub", encoding="utf-8")

    def _raise_timeout(*args, **kwargs):
        raise subprocess.TimeoutExpired(cmd=kwargs.get("args", "exiftool"), timeout=20)

    monkeypatch.setattr("subprocess.run", _raise_timeout)

    metadata, available, error_kind, error = read_exiftool_metadata(media_file, exiftool_path=tool, group_names=True)

    assert metadata is None
    assert available is True
    assert error_kind == "timeout"
    assert error is not None


def test_read_exiftool_metadata_requests_grouped_short_time_tags(monkeypatch, tmp_path: Path) -> None:
    media_file = tmp_path / "photo.jpg"
    media_file.write_bytes(b"jpg")
    tool = tmp_path / "exiftool.exe"
    tool.write_text("stub", encoding="utf-8")
    captured: dict[str, object] = {}

    def _run(command, **kwargs):
        captured["command"] = command
        return SimpleNamespace(stdout='[{"SourceFile":"photo.jpg","EXIF:DateTimeOriginal":"2024:08:10 11:12:13"}]')

    monkeypatch.setattr("subprocess.run", _run)

    metadata, available, error_kind, error = read_exiftool_metadata(media_file, exiftool_path=tool, group_names=True)

    assert available is True
    assert error_kind is None
    assert error is None
    assert metadata == {"SourceFile": "photo.jpg", "EXIF:DateTimeOriginal": "2024:08:10 11:12:13"}
    command = captured["command"]
    assert "-json" in command
    assert "-s" in command
    assert "-G1" in command
    assert "-time:all" in command


def test_read_exiftool_metadata_batch_accepts_grouped_source_file(monkeypatch, tmp_path: Path) -> None:
    media_file = tmp_path / "photo.jpg"
    media_file.write_bytes(b"jpg")
    tool = tmp_path / "exiftool.exe"
    tool.write_text("stub", encoding="utf-8")
    payload = [
        {
            "File:SourceFile": str(media_file),
            "EXIF:DateTimeOriginal": "2024:08:10 11:12:13",
        }
    ]

    def _run(command, **kwargs):
        return SimpleNamespace(stdout=json.dumps(payload))

    monkeypatch.setattr("subprocess.run", _run)

    metadata = read_exiftool_metadata_batch([media_file], exiftool_path=tool, group_names=True)

    assert metadata[media_file]["EXIF:DateTimeOriginal"] == "2024:08:10 11:12:13"
