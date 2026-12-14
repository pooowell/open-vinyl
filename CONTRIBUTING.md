# Contributing to Open Vinyl

Thanks for helping make vinyl metadata open, accurate, and easy to build on!

## Core Principles

1. **CC0-only catalog data:** Never ingest or commit scraped marketplace prices, proprietary APIs, CC BY-SA prose, or re-hosted copyrighted cover images. Cover art is link-only (Cover Art Archive).
2. **Read-only catalog `GET`s:** Public lookup endpoints stay stateless, read-only, and CDN-cacheable.
3. **Provenance first:** Every inferred link or derived field records its source/rule and measured precision rather than silently overwriting upstream facts.

## Local Setup

```bash
uv sync --group dev
uv run --group dev python -m pytest -v
```

To verify the OpenAPI spec hasn't drifted from `src/openvinyl/api.py`:

```bash
uv run openvinyl openapi --out /tmp/openapi.json
diff -u site/api-reference/openapi.json /tmp/openapi.json
```

If you changed `web/`:

```bash
cd web && npm ci && npm run lint && npx next typegen && npx tsc --noEmit && npm run build
```

## Pull Requests

- Target the `qa` branch for feature/fix PRs (`main` is reserved for verified production releases).
- Ensure all CI checks pass: `pytest`, OpenAPI spec sync, PostgreSQL migrations smoke test, `web/` build, and `shellcheck` on `web/public/ov`.
- Include concrete **Before → After** real data or API response examples in your PR description whenever changing API responses, matching logic, or catalog SQL.
