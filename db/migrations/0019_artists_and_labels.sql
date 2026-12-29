-- 0019: Vinyl-only artist & label catalog tables and traversal indexes.
--
-- Keeps hosted Postgres lean by storing only artists and labels referenced by
-- at least one vinyl album or pressing (~1.29M artists, ~491k labels vs 12.8M
-- raw Discogs rows), with precomputed album/pressing counts and trigram search.

ALTER TABLE catalog.pressing
    ADD COLUMN IF NOT EXISTS label_ids bigint[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS catalog_album_artist_ids_gin
    ON catalog.album USING gin (artist_ids);

CREATE INDEX IF NOT EXISTS discogs_release_label_label_release_idx
    ON discogs.release_label (label_id, release_id)
    WHERE label_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS catalog.artist (
    id              bigint PRIMARY KEY,        -- Discogs artist id
    name            text NOT NULL,
    name_clean      text NOT NULL,             -- Discogs disambiguation number stripped
    album_count     integer NOT NULL DEFAULT 0,
    pressing_count  integer NOT NULL DEFAULT 0,
    urls            text[] NOT NULL DEFAULT '{}',
    search_text     text NOT NULL              -- lower(name_clean) for trigram search
);

CREATE INDEX IF NOT EXISTS catalog_artist_search_trgm
    ON catalog.artist USING gin (search_text gin_trgm_ops);

CREATE INDEX IF NOT EXISTS catalog_artist_albums_idx
    ON catalog.artist (album_count DESC, id);

CREATE TABLE IF NOT EXISTS catalog.label (
    id                 bigint PRIMARY KEY,     -- Discogs label id
    name               text NOT NULL,
    name_clean         text NOT NULL,
    parent_label_id    bigint,
    parent_label_name  text,
    pressing_count     integer NOT NULL DEFAULT 0,
    urls               text[] NOT NULL DEFAULT '{}',
    search_text        text NOT NULL
);

CREATE INDEX IF NOT EXISTS catalog_label_search_trgm
    ON catalog.label USING gin (search_text gin_trgm_ops);

CREATE INDEX IF NOT EXISTS catalog_label_pressings_idx
    ON catalog.label (pressing_count DESC, id);

CREATE INDEX IF NOT EXISTS catalog_label_parent_idx
    ON catalog.label (parent_label_id)
    WHERE parent_label_id IS NOT NULL;
