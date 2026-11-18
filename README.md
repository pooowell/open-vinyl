# Open Vinyl

An open catalog of vinyl albums and pressings, built from open data (Discogs, MusicBrainz, Wikidata, Cover Art Archive), with an API to identify a record by barcode, code or cover photo.

- **8.1M** vinyl pressings grouped into **3.9M** albums
- Album-first API: every lookup returns albums, with the matching pressings attached for apps that want them
- Every value carries its provenance: source data, derived values (with the rule and its measured precision) and user contributions are kept apart
- Self-hosted; no photos stored, nothing scraped, no marketplace prices

Documentation: [`site/`](site/) (Mintlify). Preview it with `cd site && npx mint dev`.

App: [`app/`](app/) is **Vinyl Destination**, a Next.js app built on the API. Sign in with an email link, scan barcodes to build your collection, then share it and compare with friends. See [app/README.md](app/README.md).

## Quickstart

Requirements: Python 3.12+, [uv](https://docs.astral.sh/uv/), PostgreSQL 16 with `pg_trgm` (and [pgvector](https://github.com/pgvector/pgvector) for cover photos).

```bash
uv sync                          # add --extra embed for cover photo matching
createdb openvinyl
cp .env.example .env             # adjust DATABASE_URL if needed
uv run openvinyl migrate

# load sources (downloads go in data/, which is git-ignored)
uv run openvinyl ingest all --dump 2026-11-01
uv run openvinyl ingest-mb all --export 20261114-002230
uv run openvinyl ingest-wikidata

uv run openvinyl build-catalog   # albums + pressings, then derived fields
uv run openvinyl serve           # API at http://127.0.0.1:8000, docs at /docs
```

```bash
curl "http://127.0.0.1:8000/v1/albums?barcode=889854626310"
```

## CLI

| Command | Does |
|---|---|
| `migrate`, `status` | Apply migrations; list tables and row counts |
| `ingest`, `ingest-mb`, `ingest-wikidata` | Load Discogs, MusicBrainz and Wikidata |
| `build-catalog` | Rebuild albums and pressings, then derived fields |
| `derive [--report]` | Rebuild derived fields; show each rule's metrics vs. the previous run |
| `embed-covers` | Embed Cover Art Archive front covers for photo matching (resumable) |
| `serve` | Run the API |
| `openapi` | Write the OpenAPI spec used by the docs site |

## Layout

| Path | What |
| --- | --- |
| `src/openvinyl/` | Python package: loaders, catalog build, derivation, API, CLI |
| `src/openvinyl/sql/` | Catalog build, derived fields and audit SQL |
| `db/migrations/` | Numbered SQL migrations, applied in order |
| `app/` | Vinyl Destination: the collection app (Next.js) |
| `site/` | Mintlify documentation, including the API reference |
| `docs/` | Design doc, data audit, field decisions |
| `eval/` | Search evaluations (`uv run python eval/codes.py 2001 300`) |
| `data/` | Downloaded dumps (git-ignored) |

## Database

| Schema | Holds |
| --- | --- |
| `discogs`, `musicbrainz`, `cover_art_archive`, `wikidata` | Source data as loaded |
| `cover` | Cover image embeddings (no images) |
| `catalog` | Albums and pressings built from the sources |
| `derived` | Derived values, rules and per-build metrics |
| `contrib` | User submissions awaiting review |
| `app` | Vinyl Destination accounts, sessions, collections and friends |
| `ops` | Ingest runs and migration history |
| `audit` | Coverage flags per pressing (built by `sql/audit.sql`) |

## Data and license

Discogs data dumps, MusicBrainz core data and Wikidata are CC0. Cover Art Archive images belong to their rights holders and are linked, never stored. Code license: [Apache-2.0](LICENSE).
