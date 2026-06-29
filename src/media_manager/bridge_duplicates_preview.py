"""Duplicates preview bridge for the Tauri desktop app.

Called by the Rust backend via subprocess:
    python -m media_manager.bridge_duplicates_preview

Reads DuplicateScanConfig JSON from stdin.
Output: scan result JSON on stdout. Errors: JSON on stderr.

This bridge ONLY calls scan_exact_duplicates() — it never deletes,
moves, or modifies files. The destructive apply path is not imported.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path

from media_manager.duplicates import (
    DuplicateScanConfig,
    ExactDuplicateGroup,
    scan_exact_duplicates,
    scan_exact_duplicates_fast,
)

from media_manager.bridge_base import fail as _fail
from media_manager.core.progress_tracker import SimpleProgressTracker

logger = logging.getLogger(__name__)


def _progress_to_stderr(message: str) -> None:
    """Write progress message as JSON to stderr for the Rust bridge to forward."""
    print(json.dumps({"progress": message}), file=sys.stderr, flush=True)


def _emit_early_group(group: ExactDuplicateGroup) -> None:
    """Write a confirmed duplicate group as compact JSON on stdout immediately."""
    entry = _serialize_group(group)
    print(json.dumps(entry, ensure_ascii=False), flush=True)


def _serialize_group(group) -> dict:
    return {
        "files": [str(p) for p in group.files],
        "file_size": group.file_size,
        "sample_digest": group.sample_digest,
        "full_digest": group.full_digest,
        "same_name": group.same_name,
        "same_suffix": group.same_suffix,
        "extension_summary": group.extension_summary,
        "media_kind_summary": group.media_kind_summary,
    }


def cmd_preview() -> int:
    """Scan duplicates from stdin JSON config, emit preview result.

    Supports mode param: "exact" (default), "phash", "cnn", "all".
    Exact mode is unchanged from original behaviour.
    """
    raw = sys.stdin.read()
    if not raw.strip():
        return _fail("Empty stdin. Expected JSON DuplicateScanConfig.")

    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        return _fail(f"Invalid JSON input: {exc}")

    source_dirs_raw = payload.get("source_dirs", [])
    if not source_dirs_raw:
        return _fail("source_dirs is required and must be non-empty.")

    mode = payload.get("mode", "exact")  # "exact" | "phash" | "cnn" | "all"

    config = DuplicateScanConfig(
        source_dirs=[Path(p) for p in source_dirs_raw],
        include_patterns=tuple(payload.get("include_patterns", ())),
        exclude_patterns=tuple(payload.get("exclude_patterns", ())),
        min_size_bytes=payload.get("min_size_bytes"),
        max_size_bytes=payload.get("max_size_bytes"),
        use_date_prefilter=payload.get("use_date_prefilter", True),
        date_prefilter_threshold=payload.get("date_prefilter_threshold", 50),
    )

    output: dict = {"kind": "preview", "mode": mode}

    try:
        logger.info("Starting duplicate scan preview (mode=%s): %d source dirs", mode, len(config.source_dirs))

        if mode in ("exact", "all"):
            use_fast = payload.get("fast", True)
            tracker = SimpleProgressTracker()
            if use_fast:
                result = scan_exact_duplicates_fast(config, progress_callback=_progress_to_stderr, early_group_callback=_emit_early_group, tracker=tracker)
            else:
                result = scan_exact_duplicates(config, progress_callback=_progress_to_stderr, early_group_callback=_emit_early_group)
            output.update({
                "scanned_files": result.scanned_files,
                "size_candidate_groups": result.size_candidate_groups,
                "size_candidate_files": result.size_candidate_files,
                "sampled_files": result.sampled_files,
                "hashed_files": result.hashed_files,
                "exact_groups": [_serialize_group(g) for g in result.exact_groups],
                "exact_duplicate_files": result.exact_duplicate_files,
                "exact_duplicates": result.exact_duplicates,
                "errors": result.errors,
                "skipped_filtered_files": result.skipped_filtered_files,
                "extension_summary": result.extension_summary,
                "media_kind_summary": result.media_kind_summary,
            })

        if mode in ("phash", "cnn", "all"):
            _img_exts = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tiff", ".tif"}
            image_paths = [
                p for d in config.source_dirs
                for p in d.rglob("*")
                if p.is_file() and p.suffix.lower() in _img_exts
            ]

        if mode in ("phash", "all"):
            from media_manager.core.duplicate_phash import find_near_duplicates
            phash_groups = find_near_duplicates(image_paths, threshold=payload.get("phash_threshold", 8))
            output["phash_groups"] = [[str(p) for p in g] for g in phash_groups]

        if mode in ("cnn", "all"):
            from media_manager.core.duplicate_cnn import find_scene_duplicates
            cnn_groups = find_scene_duplicates(image_paths, threshold=payload.get("cnn_threshold", 0.9))
            output["cnn_groups"] = [[str(p) for p in g] for g in cnn_groups]

    except (OSError, ValueError, RuntimeError, TypeError, ImportError) as exc:
        logger.error("Duplicate scan preview failed: %s", exc)
        return _fail(f"Duplicate scan failed: {exc}")

    print(json.dumps(output, ensure_ascii=False), flush=True)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="media_manager.bridge_duplicates_preview",
        description="Duplicates preview bridge for Tauri desktop app (read-only scan, never modifies files).",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    return cmd_preview()


if __name__ == "__main__":
    raise SystemExit(main())
