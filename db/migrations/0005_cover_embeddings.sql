-- 0005: cover image embeddings for photo matching.
--
-- We never store or re-host cover images (they aren't CC0). Each Cover Art
-- Archive thumbnail is downloaded, embedded, and discarded; only the vector
-- and the CAA image id are kept, so the image can always be linked, not copied.

create extension if not exists vector;
create schema cover;

create table cover.embedding (
    caa_image_id   bigint primary key,              -- cover_art_archive.cover_art.id
    mb_release_id  integer not null,                -- musicbrainz.release.id
    model          text not null,                   -- e.g. 'ViT-B-32/laion2b_s34b_b79k'
    embedding      vector(512) not null,            -- L2-normalized
    embedded_at    timestamptz not null default now()
);
create index on cover.embedding (mb_release_id);
create index cover_embedding_hnsw on cover.embedding using hnsw (embedding vector_cosine_ops);

-- Images that could not be fetched, so the backfill doesn't retry them forever.
create table cover.fetch_failure (
    caa_image_id  bigint primary key,
    http_status   integer,
    error         text,
    tried_at      timestamptz not null default now()
);
