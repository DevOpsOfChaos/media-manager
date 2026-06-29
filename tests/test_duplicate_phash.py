from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock, patch
import pytest

pytest.importorskip("imagehash")


def test_compute_phash_returns_hex_string():
    from media_manager.core.duplicate_phash import compute_phash

    mock_hash = MagicMock()
    mock_hash.__str__ = lambda self: "a3b4c5d6e7f80102"

    with patch("media_manager.core.duplicate_phash.imagehash.phash", return_value=mock_hash):
        with patch("media_manager.core.duplicate_phash.Image.open"):
            result = compute_phash(Path("/some/image.jpg"))

    assert isinstance(result, str)
    assert len(result) > 0


def test_compute_phash_returns_none_on_error(tmp_path):
    from media_manager.core.duplicate_phash import compute_phash

    result = compute_phash(tmp_path / "missing.jpg")
    assert result is None


def test_find_near_duplicates_groups_similar():
    from media_manager.core.duplicate_phash import find_near_duplicates

    paths = [Path("/a.jpg"), Path("/b.jpg"), Path("/c.jpg")]
    hashes = {
        Path("/a.jpg"): "0000000000000000",
        Path("/b.jpg"): "0000000000000003",  # 2 bits different
        Path("/c.jpg"): "ffffffffffffffff",  # very different
    }

    with patch("media_manager.core.duplicate_phash.compute_phash", side_effect=lambda p: hashes[p]):
        groups = find_near_duplicates(paths, threshold=8)

    assert len(groups) == 1
    assert set(groups[0]) == {Path("/a.jpg"), Path("/b.jpg")}


def test_find_near_duplicates_empty_input():
    from media_manager.core.duplicate_phash import find_near_duplicates

    assert find_near_duplicates([]) == []
