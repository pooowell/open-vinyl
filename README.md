<div align="center">
  <a href="https://openvinyl.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="site/logo-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="site/logo-light.svg" />
      <img alt="Open Vinyl" src="site/logo-dark.svg" width="280" />
    </picture>
  </a>

  <p><strong>The open API for vinyl records.</strong></p>
  <p>8.1M vinyl pressings grouped into 3.94M albums — built from Discogs and MusicBrainz CC0 open data with Cover Art Archive links. Free over REST, CLI, and MCP with no API key required.</p>

  <p>
    <a href="https://github.com/pooowell/open-vinyl/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/pooowell/open-vinyl/ci.yml?branch=main&style=flat-square&label=CI&color=191919&labelColor=0b0b0b" alt="CI status" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/code-Apache--2.0-191919?style=flat-square&labelColor=0b0b0b" alt="Code license: Apache-2.0" /></a>
    <a href="https://creativecommons.org/publicdomain/zero/1.0/"><img src="https://img.shields.io/badge/data-CC0--1.0-191919?style=flat-square&labelColor=0b0b0b" alt="Data license: CC0-1.0" /></a>
    <a href="pyproject.toml"><img src="https://img.shields.io/badge/python-3.12%2B-191919?style=flat-square&labelColor=0b0b0b" alt="Python 3.12+" /></a>
    <a href="https://docs.openvinyl.dev"><img src="https://img.shields.io/badge/docs-openvinyl.dev-191919?style=flat-square&labelColor=0b0b0b" alt="Documentation" /></a>
  </p>

  <p>
    <a href="https://openvinyl.dev">Website</a> ·
    <a href="https://api.openvinyl.dev/v1/health">Live API</a> ·
    <a href="https://docs.openvinyl.dev">Docs</a> ·
    <a href="https://api.openvinyl.dev/openapi.json">OpenAPI 3.1</a> ·
    <a href="https://api.openvinyl.dev/llms.txt">llms.txt</a> ·
    <a href="https://github.com/pooowell/open-vinyl/discussions">Discussions</a>
  </p>
</div>

---

## Highlights

- **8.1M vinyl pressings** grouped into **3.94M albums** (**55.2M** tracks, **1.86M** distinct song ISRCs, **643k+** verified Cover Art Archive `500px`/`1200px` front covers).
- **Free & anonymous to start:** No account or API key required (`30 req/min`, `5,000/day` per IP, open CORS `*`). Optional `ov_live_…` keys raise limits.
- **Album-first REST + CLI + MCP:** Look up records by barcode (with 1980s WEA 11/12-digit UPC fallback), artist/title, song ISRC, Spotify album ID, catalog number, matrix/runout etching, artist discography, or label catalog — plus batch endpoints up to 100 items per call and **19 read-only MCP tools**.
- **Transparent provenance:** Source data (Discogs + MusicBrainz CC0), derived fields (with rule ID and holdout precision), and community contributions stay strictly separate. Nothing scraped, no marketplace prices, and no hosted copyrighted artwork.
- **Self-hostable:** Reproducible Python 3.12 + PostgreSQL 16 pipeline with zero-downtime blue/green publishing and a reusable GitHub Actions refresh DAG.

---

## Quickstart (no key needed)

### REST API

```bash
# Look up a barcode (UPC-12 / EAN-13, with WEA 11/12-digit fallback)
curl "https://api.openvinyl.dev/v1/albums?barcode=093624952176"

# Search by artist and/or title
curl "https://api.openvinyl.dev/v1/albums?q=radiohead%20in%20rainbows"

# Resolve up to 50 song ISRCs or Spotify album IDs to vinyl albums
curl "https://api.openvinyl.dev/v1/albums?isrc=USUM71502498,USLIC0601867"
curl "https://api.openvinyl.dev/v1/albums?spotify_id=4LH4d3cOWNNsVw41Gqt2kv"

# Batch enrich up to 100 Discogs release IDs in one request
curl -X POST "https://api.openvinyl.dev/v1/pressings/batch" \
  -H "Content-Type: application/json" \
  -d '{"ids":[367104,11346765],"include":["tracklist","identifiers"]}'
```

<details>
<summary>Sample response — <code>GET /v1/albums?barcode=093624952176</code></summary>

```json
{
  "query": { "barcode": "093624952176" },
  "match": "one_album",
  "count": 1,
  "albums": [
    {
      "id": "m114267",
      "artist": "The Flaming Lips",
      "title": "Yoshimi Battles The Pink Robots",
      "year": 2002,
      "release_type": "album",
      "vinyl_versions": 14,
      "cover": "https://coverartarchive.org/release/db57ad01-a627-4008-99f9-f6497658bcc8/34257649639-500.jpg",
      "cover_lg": "https://coverartarchive.org/release/db57ad01-a627-4008-99f9-f6497658bcc8/34257649639-1200.jpg",
      "genres": ["Electronic", "Rock"],
      "pressings": {
        "matched": 6,
        "of_vinyl_versions": 14,
        "items": [
          {
            "id": 3411172,
            "country": "US",
            "year": 2011,
            "label": [{ "name": "Warner Bros. Records", "catno": "530200-1" }],
            "format": ["LP", "Remastered", "Album", "Reissue"]
          }
        ]
      }
    }
  ]
}
```

</details>

### MCP Server (19 read-only tools, no key needed)

Connect any Streamable HTTP MCP client directly to **`https://api.openvinyl.dev/mcp`**:

```bash
# Claude Code
claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp
```

Or add to your MCP client config (Cursor, Claude Desktop, Windsurf, etc.):

```json
{
  "mcpServers": {
    "open-vinyl": {
      "type": "http",
      "url": "https://api.openvinyl.dev/mcp"
    }
  }
}
```

Multi-harness agent plugin manifests (Antigravity, Claude Code, Cursor, Codex) are bundled in [`plugins/open-vinyl/`](plugins/open-vinyl/).

### Shell CLI (`ov`)

```bash
curl -fsSL https://openvinyl.dev/install.sh | sh
ov barcode 093624952176
```

---

## API & MCP Surface

| Category | REST Endpoints | MCP Tools |
| --- | --- | --- |
| **Lookup & Search** | `GET /v1/albums?q=\|barcode=\|isrc=\|spotify_id=`, `GET /v1/albums/discover`, `GET /v1/search` | `lookup_barcode`, `lookup_isrc`, `lookup_spotify_albums`, `search_albums`, `discover_albums`, `find_pressings_by_code` |
| **Batch** | `GET /v1/albums/match` (25), `POST /v1/barcodes/batch` (100), `POST /v1/albums/batch` (100), `POST /v1/pressings/batch` (100) | `batch_match_albums`, `batch_lookup_barcodes`, `batch_get_albums`, `batch_get_pressings` |
| **Albums & Pressings** | `GET /v1/albums/{id}`, `GET /v1/albums/{id}/pressings`, `GET /v1/pressings/{release_id}` | `get_album`, `list_pressings`, `get_pressing` |
| **Artists & Labels** | `GET /v1/artists`, `/v1/artists/{id}`, `/v1/artists/{id}/albums`, `GET /v1/labels`, `/v1/labels/{id}`, `/v1/labels/{id}/pressings` | `search_artists`, `get_artist`, `list_artist_albums`, `search_labels`, `get_label`, `list_label_pressings` |
| **System & Quality** | `GET /v1/derived/rules`, `GET /v1/health`, `GET /v1/me`, `GET /llms.txt` | — |

### Rate Limits & Caching

- **Anonymous tier:** `30 req/min` and `5,000 req/day` per IP. Every response includes `X-RateLimit-*` headers (`Retry-After` on `429` / `503`).
- **Higher limits:** Send `Authorization: Bearer ov_live_…` (or `X-API-Key`). Email `hello@openvinyl.dev` for keys or partnerships.
- **Caching & commercial use:** Catalog metadata and API responses are **CC0 1.0** — you may cache and store looked-up results in Postgres, Redis, CDN, or local storage and use them in commercial applications. Please do not bulk-crawl the hosted API; self-host or ingest the upstream CC0 dumps directly instead.

---

## Self-Hosting Quickstart

**Requirements:** Python 3.12+, [uv](https://docs.astral.sh/uv/), and PostgreSQL 16+ with `pg_trgm` (plus [pgvector](https://github.com/pgvector/pgvector) if enabling optional cover photo matching via `--extra embed`).

```bash
# 1. Start PostgreSQL (or use your own Postgres 16 instance)
docker compose up -d

# 2. Install dependencies & configure environment
uv sync --group dev              # add --extra embed for optional cover photo matching
cp .env.example .env             # update DATABASE_URL if needed
uv run openvinyl migrate

# 3. Check upstream Discogs & MusicBrainz dumps, download & SHA256-verify
uv run openvinyl check-upstream --json
uv run openvinyl fetch discogs
uv run openvinyl fetch musicbrainz

# 4. Ingest sources (downloads live in data/, which is git-ignored)
uv run openvinyl ingest all --dump YYYY-MM-01
uv run openvinyl ingest-mb all --export YYYYMMDD-HHMMSS

# 5. Build catalog tables, derived fields, and run quality gates
uv run openvinyl build-catalog
uv run openvinyl quality-gate

# 6. Run the FastAPI + MCP server locally (OpenAPI at /docs)
uv run openvinyl serve
```

### Configuration

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL 16+ connection string (`postgresql://localhost/openvinyl`) |
| `TARGET_DATABASE_URL` | Publish only | Direct (unpooled) Postgres URL for zero-downtime blue/green `publish` |
| `OPENVINYL_REQUIRE_KEYS` | No | Set to `1` to require API keys on `/v1` (off by default) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | No | Shared rate-limit counters for multi-replica / serverless deployments (also reads `KV_REST_API_*`) |
| `OPENVINYL_ADMIN_TOKEN` | No | Token enabling hidden `/v1/admin/*` telemetry and key endpoints (fail-closed when unset) |
| `OPENVINYL_TELEMETRY` | No | Set to `0` to disable request telemetry writes |

### CLI Commands

| Command | Description |
| --- | --- |
| `migrate`, `status` | Apply numbered SQL migrations; inspect tables and row counts |
| `check-upstream` | Check Discogs & MusicBrainz dump freshness against `ops.ingest_run` (`--json`, `--github-output`) |
| `fetch discogs \| musicbrainz` | Download and SHA256-verify upstream dumps (skips already-verified files) |
| `ingest`, `ingest-mb` | Stream-load Discogs XML and MusicBrainz core, tracks/ISRC, and Cover Art Archive dumps |
| `build-catalog` | Rebuild `catalog.album`, `catalog.pressing`, `catalog.album_isrc`, and derived fields |
| `derive [--report]` | Rebuild derived fields and inspect precision / holdout metrics |
| `quality-gate` | Run pre-publish row-count, cover, ISRC, and derived-precision assertions |
| `publish [--only ...] [--resume]` | Zero-downtime blue/green publish to `TARGET_DATABASE_URL` |
| `serve` | Run the FastAPI + MCP server locally |
| `keys list \| create \| revoke \| plan` | Manage optional developer API keys and plans |
| `openapi` | Export `site/api-reference/openapi.json` from FastAPI |

### Automated Refreshes

[`.github/workflows/refresh-catalog.yml`](.github/workflows/refresh-catalog.yml) is a public, secret-free reusable workflow implementing a 5-node DAG (`check-upstream` → parallel `refresh-discogs` / `refresh-musicbrainz` → `build-catalog` → `quality-gates` → zero-downtime `publish`). Call it from a separate private operations repository that hosts your build runner and `TARGET_DATABASE_URL` secret — never attach a self-hosted runner directly to a public repository.

---

## Repository Layout

| Path | What |
| --- | --- |
| [`src/openvinyl/`](src/openvinyl/) | Python package: FastAPI REST API, Streamable HTTP MCP server, loaders, pipeline, blue/green publisher, CLI |
| [`src/openvinyl/sql/`](src/openvinyl/sql/) | Catalog build, derived fields, and audit SQL |
| [`db/migrations/`](db/migrations/) | Numbered SQL migrations (`0001`–`0019`), applied in order |
| [`site/`](site/) | Mintlify documentation and synced OpenAPI 3.1 spec (`docs.openvinyl.dev`) |
| [`plugins/open-vinyl/`](plugins/open-vinyl/) | Multi-harness AI agent plugin bundle and skill |
| [`tests/`](tests/) | Unit test suite (`uv run --group dev python -m pytest -v`) |
| [`app.py`](app.py), [`vercel.json`](vercel.json), [`Dockerfile`](Dockerfile) | Serverless Vercel Functions entrypoint and self-host container image |

---

## Contributing & Security

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, CI requirements, Conventional Commits, and CC0 data rules.
- **Code of Conduct:** Participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- **Security:** Please report vulnerabilities privately per [SECURITY.md](SECURITY.md) rather than opening a public issue.

---

## Data, License & Attribution

- **Code:** [Apache-2.0](LICENSE)
- **Catalog data & API outputs:** [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (built from Discogs monthly XML dumps and MusicBrainz core data).
- **Cover images:** Linked directly from the [Cover Art Archive](https://coverartarchive.org/) and never hosted or re-licensed by Open Vinyl; artwork remains the property of its respective rights holders.
- **Built by [Tiny Portal LLC](https://tinyportal.studio)** — powering **[cr8d](https://cr8d.app)**. Not affiliated with Discogs or MetaBrainz Foundation. © 2026 Tiny Portal LLC.
