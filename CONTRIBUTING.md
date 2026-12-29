# Contributing to Open Vinyl

Thanks for helping make vinyl metadata open, accurate, and easy to build on!

## Core Principles

1. **CC0-only catalog data:** Never ingest or commit scraped marketplace prices, proprietary APIs, CC BY-SA prose, or re-hosted copyrighted cover images. Cover art is link-only (Cover Art Archive).
2. **Read-only catalog `GET`s:** Public lookup endpoints stay stateless, read-only, and CDN-cacheable.
3. **Provenance first:** Every inferred link or derived field records its source/rule and measured precision rather than silently overwriting upstream facts.
4. **Secret-free public repo:** Never commit credentials, private hostnames, or local environment files.

## Local Setup

Requirements: Python 3.12+ and [uv](https://docs.astral.sh/uv/).

```bash
uv sync --group dev
uv run --group dev python -m pytest -v
```

To verify the OpenAPI spec hasn't drifted from `src/openvinyl/api.py`:

```bash
uv run openvinyl openapi --out /tmp/openapi.json
diff -u site/api-reference/openapi.json /tmp/openapi.json
```

If you changed `src/openvinyl/api.py` routes or schemas, regenerate the checked-in spec:

```bash
uv run openvinyl openapi
```

To test SQL migrations locally against PostgreSQL 16 (requires Docker or a local Postgres install):

```bash
docker compose up -d
DATABASE_URL=postgresql://openvinyl:openvinyl@127.0.0.1:5432/openvinyl uv run openvinyl migrate
DATABASE_URL=postgresql://openvinyl:openvinyl@127.0.0.1:5432/openvinyl uv run openvinyl status
```

## Pull Requests

- Use [Conventional Commit](https://www.conventionalcommits.org/) prefixes in PR titles and commits (`feat:`, `fix:`, `perf:`, `docs:`, `refactor:`, `test:`, `chore:`) so automated changelog and release notes stay accurate.
- Ensure all CI checks pass: `pytest`, OpenAPI spec sync, and PostgreSQL migrations smoke test.
- Include concrete **Before → After** real data or API response examples in your PR description whenever changing API responses, matching logic, MCP tools, or catalog SQL.
- All participants are expected to follow our [Code of Conduct](CODE_OF_CONDUCT.md).
