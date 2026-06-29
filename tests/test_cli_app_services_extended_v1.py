from __future__ import annotations

import json
from pathlib import Path

from media_manager.cli_app_services import main as services_main


def _write_json(path: Path, payload: dict[str, object]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload), encoding="utf-8")


def _write_minimal_bundle(bundle: Path) -> None:
    _write_json(bundle / "bundle_manifest.json", {"status": "ok", "summary": {"ready_group_count": 0}})
    _write_json(bundle / "people_report.json", {"schema_version": 1})
    _write_json(bundle / "people_review_workflow.json", {"workflow": "people_review"})
    _write_json(bundle / "people_review_workspace.json", {"workspace": "people_review_workspace"})
    (bundle / "summary.txt").write_text("summary", encoding="utf-8")
    _write_json(bundle / "assets" / "people_review_assets.json", {"assets": []})


def test_cli_validate_people_bundle(tmp_path: Path, capsys) -> None:
    bundle = tmp_path / "bundle"
    _write_minimal_bundle(bundle)

    assert services_main(["validate-people-bundle", "--bundle-dir", str(bundle), "--json"]) == 0
    payload = json.loads(capsys.readouterr().out)

    assert payload["status"] == "ok"
    assert payload["ready_for_gui"] is True


