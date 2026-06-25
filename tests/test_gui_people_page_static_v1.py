from __future__ import annotations

from pathlib import Path


PEOPLE_PAGE = Path(__file__).resolve().parents[1] / "desktop" / "src" / "pages" / "PeoplePage.tsx"
FACE_REVIEW_SWIPER = Path(__file__).resolve().parents[1] / "desktop" / "src" / "components" / "shared" / "FaceReviewSwiper.tsx"


def test_people_page_does_not_expose_unbacked_filters() -> None:
    source = PEOPLE_PAGE.read_text(encoding="utf-8")

    assert "qualityFilter" not in source
    assert 'value="recent"' not in source
    assert "Face quality filter" not in source


def test_people_page_invalidates_scan_state_when_source_changes() -> None:
    source = PEOPLE_PAGE.read_text(encoding="utf-8")

    assert 'localStorage.setItem("people_scan_enabled", "false")' in source
    assert "setScanResult(null)" in source
    assert "setScanStatus(null)" in source
    assert "setLastScanTime(null)" in source
    assert "Scan off" in source


def test_face_review_swiper_surfaces_save_errors() -> None:
    source = FACE_REVIEW_SWIPER.read_text(encoding="utf-8")

    assert "console.error" not in source
    assert 'role="alert"' in source
    assert "setError(String(e)" in source
    assert "disabled={saving || !catalogPath}" in source
