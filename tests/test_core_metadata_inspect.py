from __future__ import annotations

from pathlib import Path

from media_manager.core.metadata.inspect import extract_date_candidates, inspect_media_file
from media_manager.core.organizer.planner import _inspection_from_cached_metadata_date


def test_extract_date_candidates_prefers_priority_order_and_grouped_tags() -> None:
    metadata = {
        "QuickTime:CreateDate": "2024:08:10 11:12:13",
        "EXIF:DateTimeOriginal": "2023:07:09 08:07:06",
        "File:FileModifyDate": "2025:01:02 03:04:05",
    }

    candidates = extract_date_candidates(metadata)

    assert [item.source_tag for item in candidates] == [
        "EXIF:DateTimeOriginal",
        "QuickTime:CreateDate",
        "File:FileModifyDate",
    ]


def test_extract_date_candidates_prefers_video_capture_tags_over_file_timestamps() -> None:
    metadata = {
        "File:FileModifyDate": "2026:01:02 03:04:05",
        "QuickTime:MediaCreateDate": "2024:08:10 11:12:13",
        "QuickTime:TrackCreateDate": "2024:08:10 11:12:14",
    }

    candidates = extract_date_candidates(metadata)

    assert [item.source_tag for item in candidates] == [
        "QuickTime:MediaCreateDate",
        "QuickTime:TrackCreateDate",
        "File:FileModifyDate",
    ]


def test_extract_date_candidates_applies_matching_exif_offset_tag() -> None:
    metadata = {
        "EXIF:DateTimeOriginal": "2024:08:10 11:12:13",
        "EXIF:OffsetTimeOriginal": "-07:00",
        "File:FileModifyDate": "2026:01:02 03:04:05",
    }

    candidates = extract_date_candidates(metadata)

    assert candidates[0].source_tag == "EXIF:DateTimeOriginal"
    assert candidates[0].value == "2024:08:10 11:12:13-07:00"


def test_inspect_media_file_falls_back_to_file_mtime_when_no_metadata(monkeypatch, tmp_path: Path) -> None:
    media_file = tmp_path / "photo.jpg"
    media_file.write_bytes(b"jpg")

    monkeypatch.setattr(
        "media_manager.core.metadata.inspect._read_exiftool_metadata",
        lambda file_path, exiftool_path=None, **kwargs: (None, False, None),
    )

    inspection = inspect_media_file(media_file)

    assert inspection.path == media_file
    assert inspection.selected_source == "file_system:mtime"
    assert inspection.selected_value == inspection.file_modified_value
    assert inspection.date_candidates == []
    assert inspection.exiftool_available is False


def test_inspect_media_file_uses_first_candidate_from_metadata(monkeypatch, tmp_path: Path) -> None:
    media_file = tmp_path / "photo.jpg"
    media_file.write_bytes(b"jpg")

    monkeypatch.setattr(
        "media_manager.core.metadata.inspect._read_exiftool_metadata",
        lambda file_path, exiftool_path=None, **kwargs: (
            {
                "QuickTime:CreateDate": "2024:08:10 11:12:13",
                "EXIF:DateTimeOriginal": "2023:07:09 08:07:06",
            },
            True,
            None,
        ),
    )

    inspection = inspect_media_file(media_file)

    assert inspection.selected_source == "EXIF:DateTimeOriginal"
    assert inspection.selected_value == "2023:07:09 08:07:06"
    assert inspection.metadata_available is True
    assert inspection.exiftool_available is True
    assert [item.source_tag for item in inspection.date_candidates] == [
        "EXIF:DateTimeOriginal",
        "QuickTime:CreateDate",
    ]


def test_photo_datetime_original_candidate_beats_file_system_timestamp(monkeypatch, tmp_path: Path) -> None:
    media_file = tmp_path / "photo.jpg"
    media_file.write_bytes(b"jpg")

    monkeypatch.setattr(
        "media_manager.core.metadata.inspect._read_exiftool_metadata",
        lambda file_path, exiftool_path=None, **kwargs: (
            {
                "File:FileModifyDate": "2026:01:02 03:04:05",
                "EXIF:DateTimeOriginal": "2024:08:10 11:12:13",
            },
            True,
            None,
            None,
        ),
    )

    inspection = inspect_media_file(media_file)

    assert inspection.selected_source == "EXIF:DateTimeOriginal"
    assert inspection.selected_value == "2024:08:10 11:12:13"


def test_cached_file_system_fallback_is_not_reused_as_metadata_candidate(tmp_path: Path) -> None:
    media_file = tmp_path / "photo.jpg"
    media_file.write_bytes(b"jpg")
    cached_dates = {
        str(media_file): ("2026-01-02 03:04:05", "file_system:mtime"),
    }

    inspection = _inspection_from_cached_metadata_date(media_file, cached_dates)

    assert inspection is None
