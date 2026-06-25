from __future__ import annotations

from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
CAMERA_IMPORT = ROOT / "desktop" / "src" / "components" / "shared" / "CameraImport.tsx"
SOURCE_DETECTOR = ROOT / "desktop" / "src" / "components" / "shared" / "SourceDetector.tsx"
DUPLICATES_PAGE = ROOT / "desktop" / "src" / "pages" / "DuplicatesPage.tsx"
ORGANIZE_PAGE = ROOT / "desktop" / "src" / "pages" / "OrganizePage.tsx"
RENAME_PAGE = ROOT / "desktop" / "src" / "pages" / "RenamePage.tsx"
SETTINGS_PAGE = ROOT / "desktop" / "src" / "pages" / "SettingsPage.tsx"
TAURI_BRIDGE = ROOT / "desktop" / "src" / "lib" / "tauri-bridge.ts"
PREFLIGHT_GUARD = ROOT / "desktop" / "src" / "lib" / "preflight-guard.ts"
APP = ROOT / "desktop" / "src" / "App.tsx"
ONBOARDING_PAGE = ROOT / "desktop" / "src" / "pages" / "OnboardingPage.tsx"
USE_DOCTOR_CHECK = ROOT / "desktop" / "src" / "components" / "shared" / "useDoctorCheck.ts"
DOCTOR_CHECK_SURFACE = ROOT / "desktop" / "src" / "components" / "shared" / "DoctorCheckSurface.tsx"
PAGE_HEADER = ROOT / "desktop" / "src" / "components" / "layout" / "PageHeader.tsx"


def test_camera_import_keeps_operational_feedback_visible() -> None:
    source = CAMERA_IMPORT.read_text(encoding="utf-8")

    assert "const foundSources: SourcePreview[] = []" in source
    assert "No readable DCIM folders found" in source
    assert "(importing || importLog.length > 0)" in source
    assert 'role="alert"' in source
    assert "localStorage.setItem(\"default_source_dir\", dir)" in source


def test_source_detector_has_empty_and_error_states() -> None:
    source = SOURCE_DETECTOR.read_text(encoding="utf-8")

    assert "No suggestions found yet" in source
    assert 'role="alert"' in source
    assert "Array.isArray(selected) ? selected[0] : selected" in source
    assert "chooseSource(e.target.value, false)" in source
    assert "Select or type source directory" in source
    assert "G:\\\\Bilder_unsortiert" not in source
    assert "disabled={scanning}" in source


def test_duplicates_validates_before_advancing_and_invalidates_results() -> None:
    source = DUPLICATES_PAGE.read_text(encoding="utf-8")

    assert "isTauriAppAvailable" in source
    assert "const validateScanConfig = (): boolean" in source
    assert "if (!validateScanConfig()) return" in source
    assert "void runScan()" in source
    assert "resetScanState()" in source
    assert "[scanType, minSize, maxSize, useFastMode]" in source


def test_organize_apply_requires_current_preview_in_handler() -> None:
    source = ORGANIZE_PAGE.read_text(encoding="utf-8")

    assert "if (!preview || !previewIsCurrent)" in source
    assert "Run a current preview before executing" in source
    assert "if (preview.planned_count === 0)" in source
    assert "The current preview has no files to execute" in source
    assert "Preview required" in source
    assert "disabled={!previewIsCurrent || preview.planned_count === 0}" in source


def test_rename_apply_requires_current_preview_in_handler() -> None:
    source = RENAME_PAGE.read_text(encoding="utf-8")

    assert "isTauriAppAvailable" in source
    assert "if (!preview || !previewIsCurrent)" in source
    assert "Run a current preview before executing" in source
    assert "if (preview.planned_count === 0)" in source
    assert "The current preview has no files to execute" in source
    assert "Preview required" in source
    assert "disabled={!previewIsCurrent || preview.planned_count === 0}" in source


def test_organize_success_summary_does_not_render_undefined_counts() -> None:
    source = ORGANIZE_PAGE.read_text(encoding="utf-8")

    assert "function formatExecutionSummary(result: OrganizeExecutionResult): string" in source
    assert "const executed = getCount(result.executed_count) || copied + moved + linked" in source
    assert "formatExecutionSummary(result)" in source
    assert "result.copied_count || result.moved_count" not in source


def test_organize_apply_bridge_payload_matches_rust_command() -> None:
    source = TAURI_BRIDGE.read_text(encoding="utf-8")

    assert 'return invoke("organize_apply", { options })' in source


def test_onboarding_does_not_block_direct_tool_routes() -> None:
    app = APP.read_text(encoding="utf-8")
    onboarding = ONBOARDING_PAGE.read_text(encoding="utf-8")

    assert 'location.pathname === "/"' in app
    assert 'Desktop bridge unavailable in browser preview' in app
    assert "fixed bottom-4" not in app
    assert 'setBridgeStatus("warning")' in app
    assert 'localStorage.setItem("onboarding_complete", "true")' in onboarding


def test_doctor_check_does_not_invoke_tauri_in_browser_preview() -> None:
    source = USE_DOCTOR_CHECK.read_text(encoding="utf-8")
    surface = DOCTOR_CHECK_SURFACE.read_text(encoding="utf-8")

    assert "isTauriAppAvailable" in source
    assert "Desktop bridge unavailable in browser preview" in source
    assert "doctorCheck({" in source
    assert "Unavailable" in surface
    assert "Desktop bridge unavailable" in surface


def test_settings_and_preflight_do_not_call_unregistered_commands_directly() -> None:
    settings = SETTINGS_PAGE.read_text(encoding="utf-8")
    preflight = PREFLIGHT_GUARD.read_text(encoding="utf-8")

    assert 'invoke("clear_cache"' not in settings
    assert 'invoke("get_home_dir"' not in settings
    assert 'invoke("path_exists"' not in settings
    assert 'invoke<PreflightResult>("run_preflight"' not in preflight
    assert "doctorCheck({" in preflight


def test_page_header_handles_narrow_action_layouts() -> None:
    source = PAGE_HEADER.read_text(encoding="utf-8")

    assert "flex-wrap" in source
    assert "min-w-0 flex-1 flex-col" in source
    assert "truncate text-xs text-muted-foreground" in source
    assert "justify-end gap-2" in source
