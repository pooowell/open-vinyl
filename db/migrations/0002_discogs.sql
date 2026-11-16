-- 0002: Discogs tables, built from docs/field-decisions.json.
--
--   Core / Keep fields  -> real columns (Core ones are indexed)
--   Later fields        -> only inside the raw jsonb column
--   Drop fields         -> removed by the parser before raw is stored
--
-- Repeating XML elements (labels, formats, identifiers, tracks, ...) become child
-- tables keyed by (parent id, position), where position is the element's order
-- in the XML. Original values are never overwritten: normalized versions live
-- in extra *_normalized columns next to them.

-- Uppercase, strip everything that isn't a letter or digit.
-- 'BSK 3010' / 'bsk-3010' / 'BSK.3010' all become 'BSK3010'.
-- v0 rule, shared by catalog numbers, barcodes and runouts. Runouts will get a
-- smarter normalizer later; this one is good enough for exact-ish matching.
create function discogs.norm_code(t text) returns text
    language sql immutable parallel safe
    return nullif(upper(regexp_replace(t, '[^[:alnum:]]', '', 'g')), '');

-------------------------------------------------------------------------------
-- releases: one row per vinyl pressing
-------------------------------------------------------------------------------
create table discogs.release (
    id                  bigint primary key,           -- Discogs release id
    title               text not null,
    master_id           bigint,                       -- null for releases with no master
    is_main_release     boolean,
    country             text,
    released            text,                         -- as given: '1999-03-00', '1977', ...
    genres              text[] not null default '{}',
    styles              text[] not null default '{}',
    data_quality        text,
    dump_date           date not null,
    raw                 jsonb not null                -- full record minus Drop fields
);
create index on discogs.release (master_id);
create index on discogs.release (country);
create index release_title_trgm on discogs.release using gin (title gin_trgm_ops);

create table discogs.release_artist (
    release_id  bigint not null references discogs.release (id) on delete cascade,
    position    integer  not null,
    artist_id   bigint,
    name        text not null,
    anv         text,                                 -- name as printed on this release
    join_text   text,                                 -- ',', '&', 'Feat.' between artists
    primary key (release_id, position)
);
create index on discogs.release_artist (artist_id);
create index release_artist_name_trgm on discogs.release_artist using gin (name gin_trgm_ops);

create table discogs.release_label (
    release_id       bigint not null references discogs.release (id) on delete cascade,
    position         integer  not null,
    label_id         bigint,
    name             text not null,
    catno            text,
    catno_normalized text generated always as (discogs.norm_code(catno)) stored,
    primary key (release_id, position)
);
create index on discogs.release_label (label_id);
create index on discogs.release_label (catno_normalized);

create table discogs.release_format (
    release_id    bigint not null references discogs.release (id) on delete cascade,
    position      integer  not null,
    name          text not null,                      -- 'Vinyl', 'Box Set', ...
    qty           integer,
    text          text,                               -- free text: 'Blue Translucent', '180 Gram'
    descriptions  text[] not null default '{}',       -- 'LP', '12"', 'Reissue', ...
    primary key (release_id, position)
);
create index on discogs.release_format using gin (descriptions);

create table discogs.release_identifier (
    release_id        bigint not null references discogs.release (id) on delete cascade,
    position          integer  not null,
    type              text not null,                  -- 'Barcode', 'Matrix / Runout', ...
    value             text,
    description       text,                           -- 'Side A', 'Text', ...
    value_normalized  text generated always as (discogs.norm_code(value)) stored,
    primary key (release_id, position)
);
create index on discogs.release_identifier (type, value_normalized);
create index release_identifier_value_trgm on discogs.release_identifier using gin (value gin_trgm_ops);

create table discogs.release_track (
    release_id   bigint not null references discogs.release (id) on delete cascade,
    position     integer  not null,
    side_pos     text,                                -- 'A1', 'B2' (XML <position>)
    title        text,
    duration     text,
    primary key (release_id, position)
);

create table discogs.release_credit (                 -- XML <extraartists>
    release_id  bigint not null references discogs.release (id) on delete cascade,
    position    integer  not null,
    artist_id   bigint,
    name        text not null,
    role        text,                                 -- 'Lacquer Cut By', 'Mastered By', ...
    primary key (release_id, position)
);
create index on discogs.release_credit (artist_id);

create table discogs.release_company (
    release_id        bigint not null references discogs.release (id) on delete cascade,
    position          integer  not null,
    company_id        bigint,                         -- a Discogs label id
    name              text not null,
    entity_type_name  text,                           -- 'Pressed By', 'Mastered At', ...
    primary key (release_id, position)
);
create index on discogs.release_company (company_id);

-------------------------------------------------------------------------------
-- masters: groups pressings of one album
-------------------------------------------------------------------------------
create table discogs.master (
    id               bigint primary key,
    title            text not null,
    main_release_id  bigint,
    year             smallint,                        -- 0 in the dump means unknown -> null
    genres           text[] not null default '{}',
    styles           text[] not null default '{}',
    data_quality     text,
    dump_date        date not null,
    raw              jsonb not null
);
create index master_title_trgm on discogs.master using gin (title gin_trgm_ops);

create table discogs.master_artist (
    master_id  bigint not null references discogs.master (id) on delete cascade,
    position   integer  not null,
    artist_id  bigint,
    name       text not null,
    anv        text,
    join_text  text,
    primary key (master_id, position)
);
create index on discogs.master_artist (artist_id);

-------------------------------------------------------------------------------
-- artists
-------------------------------------------------------------------------------
create table discogs.artist (
    id            bigint primary key,
    name          text not null,
    urls          text[] not null default '{}',
    data_quality  text,
    dump_date     date not null,
    raw           jsonb not null
);
create index artist_name_trgm on discogs.artist using gin (name gin_trgm_ops);

create table discogs.artist_name_variation (
    artist_id  bigint not null references discogs.artist (id) on delete cascade,
    position   integer  not null,
    name       text not null,
    primary key (artist_id, position)
);
create index artist_name_variation_trgm on discogs.artist_name_variation using gin (name gin_trgm_ops);

create table discogs.artist_alias (
    artist_id        bigint not null references discogs.artist (id) on delete cascade,
    position         integer  not null,
    alias_artist_id  bigint,
    name             text not null,
    primary key (artist_id, position)
);

-------------------------------------------------------------------------------
-- labels
-------------------------------------------------------------------------------
create table discogs.label (
    id                 bigint primary key,
    name               text not null,
    parent_label_id    bigint,
    parent_label_name  text,
    urls               text[] not null default '{}',
    data_quality       text,
    dump_date          date not null,
    raw                jsonb not null
);
create index on discogs.label (parent_label_id);
create index label_name_trgm on discogs.label using gin (name gin_trgm_ops);

create table discogs.label_sublabel (
    label_id     bigint not null references discogs.label (id) on delete cascade,
    position     integer  not null,
    sublabel_id  bigint,
    name         text not null,
    primary key (label_id, position)
);

-- No foreign keys between entities (release -> master, release_label -> label,
-- ...) on purpose: the four files load independently and in any order, and the
-- dumps contain references to records that were deleted or merged. Joins work
-- without constraints; a data-quality check can report orphans instead.
