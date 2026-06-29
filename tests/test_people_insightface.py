from __future__ import annotations

import importlib
import sys
from unittest.mock import MagicMock, patch
from pathlib import Path

import pytest


def test_insightface_available_false_when_not_installed():
    with patch.dict("sys.modules", {"insightface": None, "cv2": None}):
        import media_manager.core.people_insightface as mod
        importlib.reload(mod)
        assert mod.insightface_available() is False


def _make_cv2_mock():
    """Return a MagicMock that acts as cv2 with a controllable imread."""
    mock_cv2 = MagicMock()
    mock_cv2.imread.return_value = MagicMock()  # non-None by default
    return mock_cv2


def test_detect_returns_list_of_detected_faces(tmp_path):
    """Integration-style: mock insightface app, verify DetectedFace objects returned."""
    mock_cv2 = _make_cv2_mock()

    with patch.dict("sys.modules", {"cv2": mock_cv2}):
        import media_manager.core.people_insightface as mod
        importlib.reload(mod)

        from media_manager.core.people_insightface import detect_faces_insightface
        from media_manager.core.people_recognition import DetectedFace

        mock_face = MagicMock()
        mock_face.bbox = [10.0, 20.0, 110.0, 120.0]  # x1,y1,x2,y2
        mock_face.embedding = [0.1] * 512
        mock_face.det_score = 0.95

        mock_app = MagicMock()
        mock_app.get.return_value = [mock_face]

        fake_img = tmp_path / "face.jpg"
        fake_img.write_bytes(b"\xff\xd8\xff" + b"\x00" * 100)

        with patch("media_manager.core.people_insightface.get_insightface_app", return_value=mock_app):
            results = detect_faces_insightface(fake_img)

    assert len(results) == 1
    face = results[0]
    assert isinstance(face, DetectedFace)
    assert face.backend == "insightface"
    assert len(face.encoding) == 512


def test_detect_returns_empty_on_no_faces(tmp_path):
    mock_cv2 = _make_cv2_mock()

    with patch.dict("sys.modules", {"cv2": mock_cv2}):
        import media_manager.core.people_insightface as mod
        importlib.reload(mod)

        from media_manager.core.people_insightface import detect_faces_insightface

        mock_app = MagicMock()
        mock_app.get.return_value = []
        fake_img = tmp_path / "empty.jpg"
        fake_img.write_bytes(b"\xff\xd8\xff" + b"\x00" * 100)

        with patch("media_manager.core.people_insightface.get_insightface_app", return_value=mock_app):
            results = detect_faces_insightface(fake_img)

    assert results == []
