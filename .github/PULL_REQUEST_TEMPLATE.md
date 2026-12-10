## Summary
<!-- What does this PR change and why? -->

## Linked Initiative / Issue
<!-- e.g. INI-01, INI-02 -->

## Verification
- [ ] `uv run pytest -v` passes
- [ ] `site/api-reference/openapi.json` regenerated if API routes/params changed
- [ ] `cd web && npm run lint && npx tsc --noEmit && npm run build` passes (if `web/` touched)
- [ ] Verified in QA (`qa.openvinyl.dev` / staging API) before promoting `qa` → `main`

## Rollback / Migration Notes
<!-- Any DB migrations, new env vars, or breaking changes? -->
