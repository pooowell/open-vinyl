---
name: search-eval-loop
description: >-
  Use this skill when optimizing Open Vinyl search, barcode/catno/runout
  matching, or derived-field precision against a measurable target (especially
  under /goal). Runs eval/codes.py, derive --report, and quality-gate in a
  disciplined baseline-to-target loop.
---

# Open Vinyl Search & Precision Eval Loop

Use this runbook to iterate toward a measurable ranking, recall, or precision
target without regressing unit tests or the OpenAPI contract.

## 1. Establish a Baseline

Before editing any query, SQL, or scoring rule, record the baseline numbers:

1. Start or confirm local PostgreSQL (`openvinyl`) and API (`http://localhost:8765`, e.g. `uv run openvinyl serve --port 8765`).
2. Run the round-trip code search eval (fix `YEAR` and `N` so runs are comparable):
   ```bash
   uv run python eval/codes.py 2001 300
   ```
3. If working on derived fields or catalog builds, capture precision/holdout metrics:
   ```bash
   uv run openvinyl derive --report
   uv run openvinyl quality-gate
   ```
4. Save the baseline table in your notes/artifact with exact metrics (`found`, `#1 (tie ok)`, `alone #1`, `right album #1`, `median ties`).

## 2. Iterate Toward the Target

For each hypothesis:
1. Make one focused, explainable change (matching normalization, tie-breaker, SQL index/scoring rule, or derived heuristic).
2. Re-run `eval/codes.py` on the same `(YEAR, N)` sample and compare every column against baseline—do not accept recall gains that collapse `alone #1` or spike `median ties` unless explicitly requested.
3. Add or update deterministic unit tests in `tests/` covering the new edge case.
4. Keep changes that move closer to the target; revert regressions immediately.

## 3. Pre-PR Gate

Before opening a PR targeting `qa`:
1. `uv run --group dev python -m pytest -v`
2. Regenerate and verify OpenAPI spec if API routes/models changed:
   ```bash
   uv run openvinyl openapi --out site/api-reference/openapi.json
   ```
3. Include the **Before → After** eval table and sample API responses in the PR description.
