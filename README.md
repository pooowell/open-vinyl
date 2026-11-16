# Open Vinyl

An open-source platform to identify, grade and inventory vinyl records, built on open (CC0) data from Discogs and MusicBrainz, with an API to build on.

Status: **M0 in progress**: database schema for the Discogs dumps.

## Setup

Requirements: Python 3.12+, [uv](https://docs.astral.sh/uv/), PostgreSQL 16 with `pg_trgm`.

```bash
# Postgres: either a local install (Homebrew: brew install postgresql@16) or Docker
docker compose up -d          # optional; see docker-compose.yml for its DATABASE_URL

createdb openvinyl            # local install only
cp .env.example .env          # adjust DATABASE_URL if needed

uv sync
uv run openvinyl migrate      # create schemas and tables
uv run openvinyl status       # list tables and row counts
```

## Layout

| Path | What |
| --- | --- |
| `docs/design.md` | Design doc: goals, sources, architecture, milestones |
| `docs/field-decisions.json` | Which Discogs fields are Core / Keep / Later / Drop |
| `db/migrations/` | Numbered SQL migrations, applied in order |
| `src/openvinyl/` | Python package and `openvinyl` CLI |
| `data/` | Downloaded dump files (git-ignored) |

## Database

| Schema | Holds |
| --- | --- |
| `discogs` | Data from the Discogs monthly dumps, vinyl only |
| `ops` | Ingest runs and migration history |
| `musicbrainz`, `catalog`, `collection` | Coming in later milestones |

## Data and license

Discogs data dumps and MusicBrainz core data are CC0. Code license: Apache-2.0.
