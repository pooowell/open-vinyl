-- 0007: the curated catalog the API serves. Rebuilt from discogs.*, musicbrainz.*,
-- wikidata.* and cover.* by `openvinyl build-catalog` (src/openvinyl/sql/build_catalog.sql).
--
-- album    = what a person means by "the record": a Discogs master, or our own group
--            for releases Discogs never put under a master
-- pressing = one Discogs vinyl release, with the album it belongs to, how we decided
--            that, and the fields apps filter on (copied here so facets are fast)

create schema catalog;

create table catalog.album (
    id                  text primary key,     -- 'm<master id>' | 'g<lowest release id>' | 'r<release id>'
    kind                text not null,        -- discogs_master | grouped | single
    discogs_master_id   bigint,
    title               text not null,
    artist              text,
    artist_ids          bigint[] not null default '{}',
    year                smallint,
    genres              text[] not null default '{}',
    styles              text[] not null default '{}',
    wikidata_genres     text[] not null default '{}',
    main_release_id     bigint,
    vinyl_versions      integer not null,
    mb_release_group    uuid,
    mb_release_group_source text,             -- musicbrainz | wikidata | member_release
    wikidata_qid        text,
    enwiki_url          text,
    cover_mb_release    uuid,                 -- Cover Art Archive image for the album card
    cover_image_id      bigint,
    search_text         text not null         -- lower(artist || ' ' || title), for trigram search
);
create index on catalog.album (discogs_master_id);
create index album_search_trgm on catalog.album using gin (search_text gin_trgm_ops);

create table catalog.pressing (
    release_id          bigint primary key,   -- Discogs release id
    album_id            text not null,
    album_link          text not null,        -- discogs_master | probable_master | grouped | own
    album_confidence    real not null,
    album_reason        text,
    artist              text,
    title               text not null,
    country             text,
    year                smallint,
    released            text,
    labels              text[] not null default '{}',
    catnos              text[] not null default '{}',
    descriptions        text[] not null default '{}',   -- 'LP', '12"', 'Reissue', 'Limited Edition', ...
    format_text         text,                           -- 'Blue Translucent', '180 Gram', ...
    plants              text[] not null default '{}',   -- 'Pressed By' companies
    has_barcode         boolean not null,
    runout_count        integer not null,
    mb_release          uuid
);
create index on catalog.pressing (album_id);
