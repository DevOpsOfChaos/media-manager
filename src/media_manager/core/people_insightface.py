"""InsightFace backend for face detection and embedding extraction.

GPU auto-detected via onnxruntime providers. Falls back to CPU silently.
Embeddings are 512-dimensional (buffalo_l model).
"""
from __future__ import annotations

import functools
import logging
from pathlib import Path

logger = logging.getLogger(__name__)

try:
    import cv2  # noqa: F401  # make patchable at module level
except Exception:
    cv2 = None  # type: ignore[assignment]

_PROVIDERS_GPU = ["CUDAExecutionProvider", "CPUExecutionProvider"]
_PROVIDERS_CPU = ["CPUExecutionProvider"]


def insightface_available() -> bool:
    try:
        import insightface  # noqa: F401
        import cv2  # noqa: F401
        return True
    except Exception:
        return False


@functools.lru_cache(maxsize=1)
def get_insightface_app():
    """Return cached InsightFace FaceAnalysis app (buffalo_l model)."""
    import insightface
    try:
        import onnxruntime as ort
        providers = _PROVIDERS_GPU if "CUDAExecutionProvider" in ort.get_available_providers() else _PROVIDERS_CPU
    except Exception:
        providers = _PROVIDERS_CPU

    logger.info("Loading InsightFace buffalo_l model (providers=%s)", providers)
    app = insightface.app.FaceAnalysis(name="buffalo_l", providers=providers)
    app.prepare(ctx_id=0, det_size=(640, 640))
    logger.info("InsightFace model loaded")
    return app


def detect_faces_insightface(image_path: Path) -> list:
    """Detect faces in image_path. Returns list[DetectedFace] (512-dim embeddings)."""
    from media_manager.core.people_recognition import DetectedFace, FaceBox

    img = cv2.imread(str(image_path))
    if img is None:
        logger.warning("InsightFace: could not read %s", image_path)
        return []

    app = get_insightface_app()
    try:
        faces = app.get(img)
    except Exception as exc:
        logger.error("InsightFace inference error on %s: %s", image_path, exc)
        return []

    results: list[DetectedFace] = []
    for idx, face in enumerate(faces):
        x1, y1, x2, y2 = (int(v) for v in face.bbox)
        box = FaceBox(top=y1, right=x2, bottom=y2, left=x1)
        encoding: tuple[float, ...] = tuple(float(v) for v in face.embedding)
        results.append(DetectedFace(
            path=image_path,
            face_index=idx,
            box=box,
            encoding=encoding,
            backend="insightface",
        ))
    return results
