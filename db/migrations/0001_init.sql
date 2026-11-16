-- 0001: schemas and extensions.
--
-- Each data source gets its own Postgres schema, so source data stays separate
-- from the merged catalog and from users' collections:
--   discogs     raw-but-structured data from the Discogs monthly dumps
--   musicbrainz (later) MusicBrainz core data
--   catalog     (later) the merged, canonical pressing records
--   collection  (later) what users own, grades, photos
--   ops         ingest runs and other bookkeeping

create extension if not exists pg_trgm;   -- fuzzy text search on titles, names, catnos

create schema if not exists discogs;
create schema if not exists ops;

-- One row per attempt to load a dump file. Every loaded row points back to the
-- dump it came from via dump_date, and this table says how that load went.
create table ops.ingest_run (
    id              bigserial primary key,
    source          text        not null,               -- 'discogs'
    entity          text        not null,               -- 'releases' | 'masters' | 'artists' | 'labels'
    dump_date       date        not null,               -- 2026-11-01
    file_name       text        not null,
    started_at      timestamptz not null default now(),
    finished_at     timestamptz,
    status          text        not null default 'running'
                    check (status in ('running', 'succeeded', 'failed')),
    records_seen    bigint      not null default 0,     -- every record in the file
    records_kept    bigint      not null default 0,     -- after the vinyl filter
    error           text
);
