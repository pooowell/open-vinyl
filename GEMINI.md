# Open Vinyl — Antigravity Workspace Rules

This repository powers **Open Vinyl** (`openvinyl.dev`, `api.openvinyl.dev`, `docs.openvinyl.dev`): an Apache-2.0 FastAPI + Streamable HTTP MCP server, Python/PostgreSQL catalog pipeline, Next.js portal (`web/`), and Mintlify docs (`site/`) built exclusively on CC0 open data.

## Core Product, Data & Security Principles

- **CC0-only catalog data:** Never ingest, scrape, or commit marketplace prices, proprietary APIs, CC BY-SA prose, or re-hosted copyrighted cover art. Cover art must remain link-only via Cover Art Archive.
- **Read-only public `GET`s:** Public lookup endpoints stay stateless, read-only, and CDN-cacheable.
- **Provenance first:** Every inferred link or derived field records its rule ID and measured holdout precision rather than silently overwriting upstream facts (see [`docs/design.md`](./docs/design.md) and [`docs/field-decisions.json`](./docs/field-decisions.json)).
- **Public repo security boundary:** Never put self-hosted runner labels, private DB URLs, or credentials into this public repository or `.github/workflows/refresh-catalog.yml`. Private runner triggers and secrets belong strictly in `pooowell/open-vinyl-ops`.

## Architecture Quick Map

- `src/openvinyl/` — FastAPI REST API, Streamable HTTP MCP server, Discogs/MusicBrainz loaders, catalog builder, blue/green publisher, and `openvinyl` CLI.
- `src/openvinyl/sql/` — Catalog build, derived field, and audit SQL.
- `db/migrations/` — Append-only numbered SQL migrations (`0001`–`0015+`). Never edit deployed migrations.
- `app.py`, `vercel.json` — Vercel Functions serverless entrypoint (Python 3.12).
- `eval/codes.py` — Round-trip search & ranking evaluation harness against local Postgres/API.
- `web/` — Next.js landing page (`openvinyl.dev`) and POSIX `ov` CLI (`web/public/ov`, `web/public/install.sh`).
- `site/` — Mintlify docs and generated `site/api-reference/openapi.json`.
- `tests/` — Pytest unit test suite.

## Verification Commands (Run Before Opening a PR)

Match `.github/workflows/ci.yml` locally before pushing:

```bash
# Python unit tests
uv sync --frozen --group dev
uv run --group dev python -m pytest -v

# OpenAPI spec sync (required whenever API schemas/routes change)
uv run openvinyl openapi --out /tmp/openapi.json
diff -u site/api-reference/openapi.json /tmp/openapi.json

# POSIX shell CLI syntax & lint (required whenever web/public/ov or install.sh changes)
sh -n web/public/ov && sh -n web/public/install.sh
shellcheck -S error web/public/ov web/public/install.sh
```

If `web/` changed, also run the checks documented in [`web/GEMINI.md`](./web/GEMINI.md).

## Git & PR Workflow (Balanced Autonomy)

- Always branch from and target **`qa`** for feature/fix PRs (`main` is reserved for verified production releases; see [`CONTRIBUTING.md`](./CONTRIBUTING.md)).
- Never push directly to `main` or `qa`.
- Include concrete **Before → After** real data or API response examples in PR descriptions whenever changing API output, matching/ranking logic, or catalog SQL.
