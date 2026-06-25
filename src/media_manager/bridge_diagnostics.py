"""Runtime diagnostics bridge for the Tauri desktop app.

Called by the Rust backend via subprocess:
    python -m media_manager.bridge_diagnostics

Output: JSON on stdout. Errors: JSON on stderr.
Reports Python version, import health, and settings path status.
"""

from __future__ import annotations

import logging
import shutil
import sys
from importlib import metadata
from pathlib import Path

from media_manager.bridge_base import emit as _emit

logger = logging.getLogger(__name__)


def get_gpu_diagnostics() -> dict:
    """Report GPU availability for face recognition."""
    info = {
        "cuda": False,
        "openvino": False,
        "opencv_dnn": False,
        "opencv_version": None,
        "recommendation": "CPU-only mode",
    }

    try:
        import cv2
        cv2_version = cv2.__version__
        info["opencv_dnn"] = True
        info["opencv_version"] = cv2_version

        try:
            net = cv2.dnn.readNetFromONNX("dummy")
            net.setPreferableBackend(cv2.dnn.DNN_BACKEND_CUDA)
            net.setPreferableTarget(cv2.dnn.DNN_TARGET_CUDA)
            info["cuda"] = True
            info["recommendation"] = "CUDA GPU available"
        except (cv2.error, OSError, RuntimeError):
            pass

        try:
            net = cv2.dnn.readNetFromONNX("dummy")
            net.setPreferableBackend(cv2.dnn.DNN_BACKEND_INFERENCE_ENGINE)
            info["openvino"] = True
            if not info["cuda"]:
                info["recommendation"] = "OpenVINO available"
        except (cv2.error, OSError, RuntimeError):
            pass
    except ImportError:
        info["recommendation"] = "OpenCV not installed"

    return info


REQUIRED_DEPENDENCIES = (
    {"name": "Pillow", "module": "PIL", "package": "Pillow"},
    {"name": "Send2Trash", "module": "send2trash", "package": "Send2Trash"},
)

FEATURE_DEPENDENCIES = (
    {"name": "OpenCV", "module": "cv2", "package": "opencv-python"},
    {"name": "dlib", "module": "dlib", "package": "dlib"},
    {"name": "NumPy", "module": "numpy", "package": "numpy"},
)


def _module_version(module: object, package_name: str | None) -> str | None:
    if package_name:
        try:
            return metadata.version(package_name)
        except metadata.PackageNotFoundError:
            pass
    raw = getattr(module, "__version__", None)
    return str(raw) if raw else None


def _check_import(module_name: str, *, name: str | None = None, package_name: str | None = None) -> dict:
    try:
        module = __import__(module_name)
        return {
            "name": name or module_name,
            "module": module_name,
            "ok": True,
            "version": _module_version(module, package_name),
        }
    except Exception as exc:
        return {
            "name": name or module_name,
            "module": module_name,
            "ok": False,
            "version": None,
            "error": str(exc),
        }


def _dependency_checks(items: tuple[dict[str, str], ...]) -> list[dict]:
    return [
        _check_import(
            item["module"],
            name=item["name"],
            package_name=item.get("package"),
        )
        for item in items
    ]


def _get_system_diagnostics() -> dict:
    """Collect system-level info: disk space, CPU count."""
    info = {}
    try:
        import multiprocessing
        info["cpu_count"] = multiprocessing.cpu_count()
    except (ImportError, NotImplementedError, OSError, RuntimeError, ValueError):
        info["cpu_count"] = None

    try:
        home = Path.home()
        usage = shutil.disk_usage(home)
        info["disk_free_gb"] = round(usage.free / (1024 ** 3), 1)
        info["disk_total_gb"] = round(usage.total / (1024 ** 3), 1)
    except (OSError, RuntimeError, TypeError, ValueError):
        info["disk_free_gb"] = None
        info["disk_total_gb"] = None

    return info


def _get_exiftool_check(exiftool_path: str | None = None) -> dict:
    """Get ExifTool availability, resolved path, and version string."""
    import subprocess
    from media_manager.exiftool import resolve_exiftool_path

    resolved = resolve_exiftool_path(Path(exiftool_path)) if exiftool_path else resolve_exiftool_path()
    if resolved is None:
        return {
            "ok": False,
            "path": None,
            "version": None,
            "error": "ExifTool executable was not found.",
        }

    cmd = [str(resolved), "-ver"]
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=10)
        if result.returncode == 0:
            return {
                "ok": True,
                "path": str(resolved),
                "version": result.stdout.strip(),
                "error": None,
            }
        return {
            "ok": False,
            "path": str(resolved),
            "version": None,
            "error": result.stderr.strip() or f"ExifTool exited with code {result.returncode}.",
        }
    except (OSError, subprocess.SubprocessError, RuntimeError, ValueError):
        return {
            "ok": False,
            "path": str(resolved),
            "version": None,
            "error": "ExifTool could not be executed.",
        }


def cmd_diagnostics() -> int:
    """Collect runtime diagnostics: Python version, imports, settings, GPU support."""
    logger.info("Diagnostics: starting")
    py_version = sys.version

    mm_import = _check_import("media_manager")
    bs_import = _check_import("media_manager.bridge_settings")
    required_dependencies = _dependency_checks(REQUIRED_DEPENDENCIES)
    feature_dependencies = _dependency_checks(FEATURE_DEPENDENCIES)
    exiftool = _get_exiftool_check()

    # Resolve settings path (same logic as bridge_settings)
    from media_manager.bridge_settings import _resolve_settings_path
    settings_path = _resolve_settings_path()

    result = {
        "python_version": py_version,
        "media_manager_import": mm_import,
        "bridge_settings_import": bs_import,
        "settings_path": str(settings_path),
        "settings_file_exists": settings_path.is_file(),
        "dependencies": {
            "required": required_dependencies,
            "features": feature_dependencies,
            "required_ok": all(item["ok"] for item in required_dependencies),
            "feature_warning_count": sum(1 for item in feature_dependencies if not item["ok"]),
        },
        "gpu": get_gpu_diagnostics(),
        "system": _get_system_diagnostics(),
        "exiftool": exiftool,
        "exiftool_version": exiftool["version"],
    }
    _emit(result)
    logger.info("Diagnostics: complete")
    return 0


def main(argv: list[str] | None = None) -> int:
    return cmd_diagnostics()


if __name__ == "__main__":
    raise SystemExit(main())
