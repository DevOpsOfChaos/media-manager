from pathlib import Path


def test_rename_preview_errors_card_uses_backend_error_count() -> None:
    page = Path("desktop/src/pages/RenamePage.tsx").read_text(encoding="utf-8")

    assert "{preview.error_count}</p>" in page
    assert 'text-muted-foreground">—</p>' not in page
