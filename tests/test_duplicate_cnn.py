from pathlib import Path
from unittest.mock import patch
import pytest

np = pytest.importorskip("numpy")


def test_find_scene_duplicates_groups_similar():
    from media_manager.core.duplicate_cnn import find_scene_duplicates

    paths = [Path("/a.jpg"), Path("/b.jpg"), Path("/c.jpg")]

    # a and b have high cosine similarity, c is different
    embeddings = {
        "/a.jpg": np.array([1.0, 0.0, 0.0]),
        "/b.jpg": np.array([0.99, 0.1, 0.0]),
        "/c.jpg": np.array([0.0, 0.0, 1.0]),
    }

    with patch("media_manager.core.duplicate_cnn._compute_embeddings", return_value=embeddings):
        groups = find_scene_duplicates(paths, threshold=0.9)

    assert len(groups) == 1
    assert set(groups[0]) == {Path("/a.jpg"), Path("/b.jpg")}


def test_find_scene_duplicates_empty():
    from media_manager.core.duplicate_cnn import find_scene_duplicates
    assert find_scene_duplicates([]) == []


def test_find_scene_duplicates_no_similar():
    from media_manager.core.duplicate_cnn import find_scene_duplicates

    paths = [Path("/a.jpg"), Path("/b.jpg")]
    embeddings = {
        "/a.jpg": np.array([1.0, 0.0]),
        "/b.jpg": np.array([0.0, 1.0]),
    }

    with patch("media_manager.core.duplicate_cnn._compute_embeddings", return_value=embeddings):
        groups = find_scene_duplicates(paths, threshold=0.9)

    assert groups == []
