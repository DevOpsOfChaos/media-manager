from __future__ import annotations

import argparse
import json
from pathlib import Path

from .core.app_services import (
    build_app_contract_inventory,
    build_app_home_state,
    read_json_object,
    write_json_object,
    write_report_service_bundle,
)
from .core.app_startup import build_app_startup_state
from .core.people_review_audit import build_people_review_apply_preview, write_people_review_apply_preview
from .core.people_review_bundle_validator import validate_people_review_bundle, write_people_review_bundle_validation


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="media-manager app-services",
        description="GUI-facing service helpers for Media Manager frontends.",
    )
    subparsers = parser.add_subparsers(dest="service_command")

    home = subparsers.add_parser("home-state", help="Build a GUI dashboard/home state from profiles, runs, and optional people bundle.")
    home.add_argument("--profile-dir", type=Path, help="Directory containing app profile JSON files.")
    home.add_argument("--run-dir", type=Path, help="Run artifact root directory.")
    home.add_argument("--people-bundle-dir", type=Path, help="Optional people review bundle directory.")
    home.add_argument("--active-page", default="dashboard", help="Active GUI page id. Default: dashboard.")
    home.add_argument("--run-limit", type=int, default=10, help="Maximum recent runs to include. Default: 10.")
    home.add_argument("--out", type=Path, help="Optional output JSON path.")
    home.add_argument("--json", action="store_true", help="Print machine-readable JSON output.")

    startup = subparsers.add_parser("startup-state", help="Build the first state object a future GUI can load at startup.")
    startup.add_argument("--gui-state", type=Path, help="Optional persisted GUI state JSON path.")
    startup.add_argument("--profile-dir", type=Path, help="Directory containing app profile JSON files.")
    startup.add_argument("--run-dir", type=Path, help="Run artifact root directory.")
    startup.add_argument("--people-bundle-dir", type=Path, help="Optional people review bundle directory.")
    startup.add_argument("--active-page", help="Override active GUI page id.")
    startup.add_argument("--out", type=Path, help="Optional output JSON path.")
    startup.add_argument("--json", action="store_true", help="Print machine-readable JSON output.")

    report = subparsers.add_parser("report-bundle", help="Build ui_state, plan_snapshot, and action_model for one report.")
    report.add_argument("--command", required=True, help="Command name for the report.")
    report.add_argument("--report-json", type=Path, required=True, help="Report JSON path.")
    report.add_argument("--command-json", type=Path, help="Optional command.json path.")
    report.add_argument("--run-id", help="Optional run id.")
    report.add_argument("--entry-limit", type=int, default=200, help="Maximum plan snapshot rows. Default: 200.")
    report.add_argument("--out-dir", type=Path, required=True, help="Directory to write derived service artifacts.")
    report.add_argument("--json", action="store_true", help="Print machine-readable JSON output.")

    contracts = subparsers.add_parser("contracts", help="Print GUI-facing app-service contract inventory.")
    contracts.add_argument("--out", type=Path, help="Optional output JSON path.")
    contracts.add_argument("--json", action="store_true", help="Print machine-readable JSON output.")

    preview = subparsers.add_parser("people-review-preview", help="Preview people review apply without writing the catalog.")
    preview.add_argument("--catalog", type=Path, required=True, help="People catalog JSON path.")
    preview.add_argument("--workflow-json", type=Path, required=True, help="Edited people review workflow JSON.")
    preview.add_argument("--report-json", type=Path, required=True, help="Original people scan report JSON with encodings.")
    preview.add_argument("--out-catalog", type=Path, help="Optional output catalog path that review-apply would write.")
    preview.add_argument("--out", type=Path, help="Optional preview output JSON path.")
    preview.add_argument("--json", action="store_true", help="Print machine-readable JSON output.")

    validate_bundle = subparsers.add_parser("validate-people-bundle", help="Validate a people review bundle directory for GUI use.")
    validate_bundle.add_argument("--bundle-dir", type=Path, required=True, help="People review bundle directory.")
    validate_bundle.add_argument("--out", type=Path, help="Optional validation output JSON path.")
    validate_bundle.add_argument("--json", action="store_true", help="Print machine-readable JSON output.")

    return parser


def _print_home_text(payload: dict[str, object]) -> None:
    profiles = payload.get("profiles", {})
    runs = payload.get("runs", {})
    print("Media Manager GUI home state")
    if isinstance(profiles, dict):
        summary = profiles.get("summary", {})
        if isinstance(summary, dict):
            print(f"  Profiles: {summary.get('profile_count', 0)}")
    if isinstance(runs, dict):
        summary = runs.get("summary", {})
        if isinstance(summary, dict):
            print(f"  Recent runs: {summary.get('run_count', 0)}")
    print(f"  Suggested next step: {payload.get('suggested_next_step')}")


def _print_report_bundle_text(payload: dict[str, object]) -> None:
    print("Report service bundle")
    print(f"  Command: {payload.get('command')}")
    print(f"  Service dir: {payload.get('service_dir')}")
    for path in payload.get("written_files", []):
        print(f"  - {path}")


def _print_contracts_text(payload: dict[str, object]) -> None:
    summary = payload.get("summary", {})
    print("GUI app-service contracts")
    print(f"  Contracts: {payload.get('contract_count', 0)}")
    if isinstance(summary, dict):
        print(f"  Stable: {summary.get('stable_contract_count', 0)}")
        print(f"  Draft: {summary.get('draft_contract_count', 0)}")
        print(f"  Sensitive: {summary.get('sensitive_contract_count', 0)}")
    for contract in payload.get("contracts", []):
        if isinstance(contract, dict):
            print(f"  - {contract.get('contract_id')}: {contract.get('title')}")


def _print_preview_text(payload: dict[str, object]) -> None:
    summary = payload.get("summary", {})
    print("People review apply preview")
    print(f"  Status: {payload.get('status')}")
    print(f"  Safe to apply: {payload.get('safe_to_apply')}")
    if isinstance(summary, dict):
        print(f"  Ready groups: {summary.get('ready_group_count', 0)}")
        print(f"  Blocked groups: {summary.get('blocked_group_count', 0)}")
        print(f"  Embeddings to add: {summary.get('embeddings_added', 0)}")
    print(f"  Next action: {payload.get('next_action')}")


def _print_validation_text(payload: dict[str, object]) -> None:
    summary = payload.get("summary", {})
    print("People review bundle validation")
    print(f"  Status: {payload.get('status')}")
    print(f"  Ready for GUI: {payload.get('ready_for_gui')}")
    if isinstance(summary, dict):
        print(f"  Errors: {summary.get('error_count', 0)}")
        print(f"  Warnings: {summary.get('warning_count', 0)}")
        print(f"  Assets: {summary.get('asset_count', 0)}")
    print(f"  Next action: {payload.get('next_action')}")


def _emit(payload: dict[str, object], *, out: Path | None, json_output: bool, text_printer) -> None:
    if out is not None:
        write_json_object(out, payload)
    if json_output:
        print(json.dumps(payload, indent=2, ensure_ascii=False))
    else:
        text_printer(payload)


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    command = args.service_command or "home-state"

    if command == "home-state":
        payload = build_app_home_state(
            profile_dir=args.profile_dir,
            run_dir=args.run_dir,
            people_bundle_dir=args.people_bundle_dir,
            active_page_id=args.active_page,
            run_limit=args.run_limit,
        )
        _emit(payload, out=args.out, json_output=args.json, text_printer=_print_home_text)
        return 0

    if command == "startup-state":
        payload = build_app_startup_state(
            gui_state_path=args.gui_state,
            profile_dir=args.profile_dir,
            run_dir=args.run_dir,
            people_bundle_dir=args.people_bundle_dir,
            active_page_id=args.active_page,
        )
        _emit(payload, out=args.out, json_output=args.json, text_printer=_print_home_text)
        return 0

    if command == "report-bundle":
        try:
            report_payload = read_json_object(args.report_json)
            command_payload = read_json_object(args.command_json) if args.command_json is not None else None
        except (OSError, ValueError, json.JSONDecodeError) as exc:
            parser.error(str(exc))
        payload = write_report_service_bundle(
            args.out_dir,
            command_name=args.command,
            report_payload=report_payload,
            command_payload=command_payload,
            run_id=args.run_id,
            entry_limit=args.entry_limit,
        )
        _emit(payload, out=None, json_output=args.json, text_printer=_print_report_bundle_text)
        return 0

    if command == "contracts":
        payload = build_app_contract_inventory()
        _emit(payload, out=args.out, json_output=args.json, text_printer=_print_contracts_text)
        return 0

    if command == "people-review-preview":
        try:
            workflow_payload = read_json_object(args.workflow_json)
            report_payload = read_json_object(args.report_json)
            payload = build_people_review_apply_preview(
                catalog_path=args.catalog,
                workflow_payload=workflow_payload,
                report_payload=report_payload,
                output_catalog_path=args.out_catalog,
            )
        except (OSError, ValueError, json.JSONDecodeError) as exc:
            parser.error(str(exc))
        if args.out is not None:
            write_people_review_apply_preview(args.out, payload)
        if args.json:
            print(json.dumps(payload, indent=2, ensure_ascii=False))
        else:
            _print_preview_text(payload)
        return 0 if payload.get("status") == "ok" else 1

    if command == "validate-people-bundle":
        payload = validate_people_review_bundle(args.bundle_dir)
        if args.out is not None:
            write_people_review_bundle_validation(args.out, payload)
        if args.json:
            print(json.dumps(payload, indent=2, ensure_ascii=False))
        else:
            _print_validation_text(payload)
        return 0 if payload.get("status") == "ok" else 1

    parser.error(f"Unsupported app service command: {command}")
    return 2


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
