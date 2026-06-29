from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from .app_services import build_app_home_state
from .people_review_bundle_validator import validate_people_review_bundle

STARTUP_SCHEMA_VERSION = 1


def _now_utc() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def build_app_startup_state(
    *,
    gui_state_path: str | Path | None = None,
    profile_dir: str | Path | None = None,
    run_dir: str | Path | None = None,
    people_bundle_dir: str | Path | None = None,
    active_page_id: str | None = None,
) -> dict[str, object]:
    """Build the first state object a future GUI can load at startup."""
    gui_state_loaded = False
    gui_state_error = None

    page_id = active_page_id or "dashboard"
    people_bundle = people_bundle_dir
    home_state = build_app_home_state(
        profile_dir=profile_dir,
        run_dir=run_dir,
        people_bundle_dir=people_bundle,
        active_page_id=page_id,
    )
    bundle_validation = validate_people_review_bundle(people_bundle) if people_bundle else None
    return {
        "schema_version": STARTUP_SCHEMA_VERSION,
        "generated_at_utc": _now_utc(),
        "kind": "app_startup_state",
        "active_page_id": page_id,
        "gui_state_path": str(gui_state_path) if gui_state_path is not None else None,
        "gui_state_loaded": gui_state_loaded,
        "gui_state_error": gui_state_error,
        "home_state": home_state,
        "people_bundle_validation": bundle_validation,
        "startup_checks": {
            "profile_dir_exists": Path(profile_dir).exists() if profile_dir is not None else None,
            "run_dir_exists": Path(run_dir).exists() if run_dir is not None else None,
            "people_bundle_dir_exists": Path(people_bundle).exists() if people_bundle else None,
        },
        "next_action": (
            "Open the people review page."
            if bundle_validation is not None and bundle_validation.get("ready_for_gui")
            else "Open the dashboard."
        ),
    }


__all__ = ["STARTUP_SCHEMA_VERSION", "build_app_startup_state"]
