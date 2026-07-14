# Program Function Audit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Verify the Python CLI/core, React desktop frontend, and Tauri Rust backend; fix only reproducible failures found during verification.

**Architecture:** Keep the audit evidence-driven: run the existing test/build entrypoints first, then trace any failure to its shared root cause before editing. Use the smallest local fix that preserves existing contracts and add or update one focused regression check when behavior changes.

**Tech Stack:** Python 3.11+ with pytest/ruff, React 19 + TypeScript + Vite, Tauri 2 Rust backend.

## Global Constraints

- Do not use the code-review-graph fallback silently; if graph tools are unavailable, state that and use repository-native inspection.
- Do not add new dependencies for fixes.
- Do not edit unrelated files or refactor opportunistically.
- Do not claim completion without fresh verification output.
- Do not implement production changes without a failing test or build failure first.

---

### Task 1: Establish Baseline

**Files:**
- Read: `pyproject.toml`
- Read: `desktop/package.json`
- Read: `desktop/src-tauri/Cargo.toml`

**Interfaces:**
- Consumes: existing test and build scripts.
- Produces: concrete failure list for later tasks.

- [ ] **Step 1: Run Python test suite**

Run: `python -m pytest -q`
Expected: PASS or a concrete failure list with file paths and assertions.

- [ ] **Step 2: Run TypeScript build**

Run: `npm run build` from `desktop`
Expected: PASS or compiler/build errors with file paths.

- [ ] **Step 3: Run Rust checks**

Run: `cargo test` from `desktop/src-tauri`
Expected: PASS or compiler/test failures with file paths.

### Task 2: Fix Reproducible Failures

**Files:**
- Modify: only files named by failing tests/builds and their direct shared dependencies.
- Test: existing failing test file, or one new focused regression test under `tests/` when Python behavior changes.

**Interfaces:**
- Consumes: Task 1 failure list.
- Produces: smallest passing fix.

- [ ] **Step 1: Trace root cause**

For each failure, read the error completely, find the direct caller/callee path with `rg`, and compare against a nearby working pattern in the same codebase.

- [ ] **Step 2: Write or identify failing check**

Use the existing failing test/build as the red check. If the failure is a missing Python behavior without a direct test, add one focused pytest test before editing production code.

- [ ] **Step 3: Implement minimal fix**

Change the shared root-cause location only. Do not introduce a new abstraction, new dependency, or broad refactor.

- [ ] **Step 4: Verify focused check**

Run the smallest command that reproduced the failure and confirm it now passes.

### Task 3: Final Verification

**Files:**
- Read: `git diff --stat`
- Read: `git diff --check`

**Interfaces:**
- Consumes: all fixes from Task 2.
- Produces: final status report.

- [ ] **Step 1: Re-run Python test suite**

Run: `python -m pytest -q`
Expected: PASS.

- [ ] **Step 2: Re-run TypeScript build**

Run: `npm run build` from `desktop`
Expected: PASS.

- [ ] **Step 3: Re-run Rust checks**

Run: `cargo test` from `desktop/src-tauri`
Expected: PASS.

- [ ] **Step 4: Check diff hygiene**

Run: `git diff --check`
Expected: no whitespace errors.

