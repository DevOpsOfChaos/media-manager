from __future__ import annotations

from datetime import datetime
from pathlib import Path

from media_manager.core.organizer.models import OrganizePlannerOptions
from media_manager.core.organizer.planner import build_organize_dry_run_date_batched, stream_organize_plan


class CaptureProgress:
    def __init__(self) -> None:
        self.ticks: list[tuple[int, int, str]] = []

    def enter_phase(self, name: str, message: str = "") -> None:
        pass

    def tick_count(self, done: int, total: int, message: str = "") -> None:
        self.ticks.append((done, total, message))

    def done(self, message: str = "") -> None:
        pass


def _resolution(path: Path, dt: datetime):
    from media_manager.core.date_resolver import DateResolution

    return DateResolution(
        path=path,
        resolved_datetime=dt,
        resolved_value=dt.strftime("%Y-%m-%d %H:%M:%S"),
        source_kind="metadata",
        source_label="EXIF:DateTimeOriginal",
        confidence="high",
        timezone_status="naive",
        reason="test fixture",
        candidates_checked=1,
    )


class TestStreamOrganizePlan:
    def test_yields_plan_entries(self, monkeypatch, tmp_path: Path) -> None:
        source = tmp_path / "source"
        target = tmp_path / "target"
        source.mkdir()
        target.mkdir()
        (source / "photo.jpg").write_bytes(b"jpg")

        monkeypatch.setattr(
            "media_manager.core.organizer.planner.resolve_capture_datetime",
            lambda file_path, exiftool_path=None, **kwargs: _resolution(file_path, datetime(2024, 8, 10, 11, 12, 13)),
        )

        options = OrganizePlannerOptions(
            source_dirs=(source,),
            target_root=target,
            pattern="{year}/{year_month_day}",
        )
        entries = list(stream_organize_plan(options))
        assert len(entries) == 1
        assert entries[0].status == "planned"
        assert entries[0].target_relative_dir.as_posix() == "2024/2024-08-10"

    def test_yields_multiple_files(self, monkeypatch, tmp_path: Path) -> None:
        source = tmp_path / "source"
        target = tmp_path / "target"
        source.mkdir()
        target.mkdir()
        (source / "a.jpg").write_bytes(b"jpg")
        (source / "b.jpg").write_bytes(b"jpg")

        monkeypatch.setattr(
            "media_manager.core.organizer.planner.resolve_capture_datetime",
            lambda file_path, exiftool_path=None, **kwargs: _resolution(file_path, datetime(2024, 8, 10, 11, 12, 13)),
        )

        options = OrganizePlannerOptions(
            source_dirs=(source,),
            target_root=target,
            pattern="{year}/{year_month_day}",
        )
        entries = list(stream_organize_plan(options))
        assert len(entries) == 2

    def test_empty_source_dir_yields_nothing(self, tmp_path: Path) -> None:
        source = tmp_path / "source"
        target = tmp_path / "target"
        source.mkdir()
        target.mkdir()

        options = OrganizePlannerOptions(
            source_dirs=(source,),
            target_root=target,
            pattern="{year}/{year_month_day}",
        )
        entries = list(stream_organize_plan(options))
        assert len(entries) == 0

    def test_missing_source_dir_is_handled(self, tmp_path: Path) -> None:
        source = tmp_path / "nonexistent"
        target = tmp_path / "target"
        target.mkdir()

        options = OrganizePlannerOptions(
            source_dirs=(source,),
            target_root=target,
            pattern="{year}/{year_month_day}",
        )
        entries = list(stream_organize_plan(options))
        for entry in entries:
            assert entry.status == "error"


def test_date_batched_progress_counts_completed_groups(monkeypatch, tmp_path: Path) -> None:
    source = tmp_path / "source"
    target = tmp_path / "target"
    source.mkdir()
    target.mkdir()
    dates = {
        "jan.jpg": datetime(2024, 1, 10, 11, 12, 13),
        "feb.jpg": datetime(2024, 2, 10, 11, 12, 13),
        "mar.jpg": datetime(2024, 3, 10, 11, 12, 13),
        "apr.jpg": datetime(2024, 4, 10, 11, 12, 13),
    }
    for name in dates:
        (source / name).write_bytes(b"jpg")

    from media_manager.core.media_cache import MediaCache

    def no_cache(cls):
        raise OSError("no cache")

    monkeypatch.setattr(MediaCache, "get", classmethod(no_cache))
    monkeypatch.setattr(
        "media_manager.exiftool.read_exiftool_metadata_batch",
        lambda paths, **kwargs: {
            path: {"EXIF:DateTimeOriginal": dates[path.name].strftime("%Y:%m:%d %H:%M:%S")}
            for path in paths
        },
    )
    monkeypatch.setattr(
        "media_manager.core.organizer.planner.inspect_media_files_batch",
        lambda paths, **kwargs: {},
    )
    monkeypatch.setattr(
        "media_manager.core.organizer.planner.resolve_capture_datetime",
        lambda file_path, exiftool_path=None, **kwargs: _resolution(file_path, dates[file_path.name]),
    )

    progress = CaptureProgress()
    plan = build_organize_dry_run_date_batched(
        OrganizePlannerOptions(source_dirs=(source,), target_root=target, pattern="{year}/{year_month_day}"),
        progress=progress,
    )

    group_ticks = [tick[:2] for tick in progress.ticks if "Processed" in tick[2]]
    assert plan.planned_count == 4
    assert group_ticks == [(1, 4), (2, 4), (3, 4), (4, 4)]
