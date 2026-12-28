# Open Vinyl

The open-source API and catalog for vinyl records — built from CC0 open data (Discogs and MusicBrainz) with Cover Art Archive links.

- **8.1M** vinyl pressings grouped into **3.94M** albums (**55.2M** tracks, **1.86M** distinct song ISRCs, **643k+** verified Cover Art Archive `500px`/`1200px` front covers)
- **Free & anonymous to start:** no account or API key needed (30 req/min, 5,000/day per IP); optional `ov_live_…` keys raise limits
- **Album-first REST + CLI + MCP:** look up records by barcode (with 1980s WEA 11/12-digit UPC fallback and `/v1/barcodes/batch`), artist/title, batch text/barcode match (`/v1/albums/match`), song ISRC (`/v1/albums?isrc=`), Spotify album ID (`/v1/albums?spotify_id=`), catalog discovery (`/v1/albums/discover`), catalog number, or matrix/runout etching
- **Transparent provenance:** source data, derived values (with rule ID and holdout precision), and community contributions are kept strictly separate — nothing scraped, no marketplace prices, no hosted copyrighted artwork

Hosted at **[openvinyl.dev](https://openvinyl.dev)** · API: **`https://api.openvinyl.dev`** · MCP: **`https://api.openvinyl.dev/mcp`** · Docs: **[docs.openvinyl.dev](https://docs.openvinyl.dev)** · Built by **[Tiny Portal LLC](https://tinyportal.studio)** (powering **[cr8d](https://cr8d.app)**)

| Part | Path | What |
| --- | --- | --- |
| API & Pipeline | [`src/openvinyl/`](src/openvinyl/) | FastAPI REST API, Streamable HTTP MCP server, loaders, catalog builder, blue/green publisher |
| Docs | [`site/`](site/) | Mintlify guides and API reference generated from `site/api-reference/openapi.json` |
| Plugins | [`plugins/open-vinyl/`](plugins/open-vinyl/) | Multi-harness AI agent plugin bundle (Agent Plugins, Antigravity, Claude Code, Cursor, Codex) |
| Refresh DAG | [`.github/workflows/refresh-catalog.yml`](.github/workflows/refresh-catalog.yml) | Public, secret-free reusable 5-node GitHub Actions catalog refresh workflow |

## Try the hosted API (no key needed)

```bash
# Look up a barcode
curl "https://api.openvinyl.dev/v1/albums?barcode=093624952176"

# Search by artist and/or title
curl "https://api.openvinyl.dev/v1/albums?q=radiohead%20in%20rainbows"

# Resolve up to 50 song ISRCs to vinyl albums
curl "https://api.openvinyl.dev/v1/albums?isrc=USUM71502498,USLIC0601867"

# Batch match up to 25 queries in one request
curl "https://api.openvinyl.dev/v1/albums/match?q=Tame+Impala+Currents&q=Fleetwood+Mac+Rumours&per_query=1"

# Connect Claude Code / any Streamable HTTP MCP client (11 tools, no key needed)
claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp
```

Or add the remote MCP server directly to any JSON MCP client config (Cursor, Claude Desktop, Windsurf, etc.):

```json
{
  "mcpServers": {
    "open-vinyl": {
      "url": "https://api.openvinyl.dev/mcp"
    }
  }
}
```

## Self-hosting quickstart

Requirements: Python 3.12+, [uv](https://docs.astral.sh/uv/), PostgreSQL 16+ with `pg_trgm` (and [pgvector](https://github.com/pgvector/pgvector) if enabling optional cover photo matching).

```bash
uv sync --group dev              # add --extra embed for cover photo matching
createdb openvinyl
cp .env.example .env             # set DATABASE_URL if needed
uv run openvinyl migrate

# Check upstream Discogs & MusicBrainz dumps, download & SHA256-verify
uv run openvinyl check-upstream --json
uv run openvinyl fetch discogs
uv run openvinyl fetch musicbrainz

# Ingest sources (downloads live in data/, which is git-ignored)
uv run openvinyl ingest all --dump YYYY-MM-01
uv run openvinyl ingest-mb all --export YYYYMMDD-HHMMSS

# Build catalog.album, catalog.pressing, catalog.album_isrc, and derived fields
uv run openvinyl build-catalog
uv run openvinyl quality-gate
uv run openvinyl serve           # API at http://127.0.0.1:8000, OpenAPI at /docs
```

Set `OPENVINYL_REQUIRE_KEYS=1` if you want to require API keys on a private instance. For multi-replica / serverless deployments (e.g. Vercel Functions + Neon Postgres), configure `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_*`) for shared rate-limit counters and publish with zero-downtime atomic table swaps via `TARGET_DATABASE_URL=... uv run openvinyl publish`.

## CLI commands

| Command | Does |
| --- | --- |
| `migrate`, `status` | Apply SQL migrations; list tables and row counts |
| `check-upstream` | Check Discogs & MusicBrainz freshness against `ops.ingest_run` (`--json`, `--github-output`) |
| `fetch discogs \| musicbrainz` | Download and SHA256-verify upstream dumps (skips already-verified files) |
| `ingest`, `ingest-mb` | Stream-load Discogs XML and MusicBrainz core, tracks/ISRC, and Cover Art Archive dumps |
| `build-catalog` | Rebuild `catalog.album`, `catalog.pressing`, `catalog.album_isrc`, and derived fields |
| `derive [--report]` | Rebuild derived fields; inspect precision and holdout metrics |
| `quality-gate` | Run pre-publish row-count, cover, ISRC, and precision assertions |
| `publish [--only ...] [--resume]` | Zero-downtime blue/green publish to `TARGET_DATABASE_URL` |
| `serve` | Run the FastAPI + MCP server locally |
| `keys list \| create \| revoke \| plan` | Manage optional developer API keys and plans |
| `openapi` | Export `site/api-reference/openapi.json` from FastAPI |

## Automated refreshes

`.github/workflows/refresh-catalog.yml` is a public, secret-free reusable workflow implementing a 5-node DAG (`check-upstream` → parallel `refresh-discogs` / `refresh-musicbrainz` → `build-catalog` → `quality-gates` → zero-downtime `publish`). Call it from a separate private operations repository that hosts your build runner and `TARGET_DATABASE_URL` secret—never attach a self-hosted runner directly to a public repository.

## Layout

| Path | What |
| --- | --- |
| `src/openvinyl/` | Python package: API, MCP server, loaders, pipeline helpers, blue/green publisher, CLI |
| `src/openvinyl/sql/` | Catalog build, derived fields, and audit SQL |
| `db/migrations/` | Numbered SQL migrations (`0001`–`0015`), applied in order |
| `app.py`, `vercel.json` | Serverless Vercel Functions entrypoint (Python 3.12, Fluid Compute) |
| `site/` | Mintlify documentation and OpenAPI spec |
| `plugins/open-vinyl/` | Multi-harness AI agent plugin manifests and skill |
| `tests/` | Unit test suite (`uv run --group dev python -m pytest -v`) |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, CI requirements, and CC0 data guidelines.

## Data and license

- **Code:** [Apache-2.0](LICENSE)
- **Catalog data & API outputs:** [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (built from Discogs monthly XML dumps and MusicBrainz core data).
- **Cover images:** Linked from the [Cover Art Archive](https://coverartarchive.org/) and never hosted or re-licensed by Open Vinyl; artwork belongs to its respective rights holders.
