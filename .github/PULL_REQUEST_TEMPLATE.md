## Summary
<!-- What does this PR change and why? -->

## Real Data / API Examples (Before → After)
<!-- Concrete requests, JSON payloads, SQL rows, or CLI output showing actual behavior changes -->

## Related Issue
<!-- e.g. Closes #123 -->

## Verification
- [ ] `uv run --group dev python -m pytest -v` passes
- [ ] `site/api-reference/openapi.json` regenerated if API routes or schemas changed (`uv run openvinyl openapi`)
- [ ] Migration tested cleanly if `db/migrations/` changed

## Rollback / Migration Notes
<!-- Any DB migrations, new env vars, or breaking changes? -->
