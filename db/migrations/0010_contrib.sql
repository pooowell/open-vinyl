-- User submissions, stored for review. Nothing here changes the catalog yet; how accepted
-- submissions join the catalog build is decided later.
--
-- No photos are stored. When a submission came with a photo, the client (or /v1/identify)
-- extracts facts from it and only those facts are kept in `evidence`, e.g.
--   {"barcode_decoded": "0 78636 80451 4", "decoded_on": "device"}
--   {"identify": {"album_id": "m12347", "similarity": 0.91, "rank": 1}}

create schema if not exists contrib;

create table contrib.submission (
    id           bigint generated always as identity primary key,
    created_at   timestamptz not null default now(),
    submitter    text not null,            -- opaque id from the client app; real accounts come later
    client       text,                     -- which app sent it
    target_kind  text not null check (target_kind in ('pressing', 'album', 'new_pressing')),
    release_id   bigint,                   -- target_kind = 'pressing'
    album_id     text,                     -- target_kind = 'album', or the album a new pressing belongs to
    field        text not null,
    value        text not null,
    evidence     jsonb not null default '{}',
    checks       jsonb not null default '{}',   -- automatic checks at submit time (see api.py)
    status       text not null default 'pending'
                 check (status in ('pending', 'accepted', 'rejected', 'superseded')),
    reviewed_at  timestamptz,
    reviewer     text,
    review_note  text,
    check (target_kind <> 'pressing' or release_id is not null),
    check (target_kind = 'pressing' or album_id is not null)
);

create index on contrib.submission (status, created_at);
create index on contrib.submission (release_id) where release_id is not null;
create index on contrib.submission (album_id) where album_id is not null;
create index on contrib.submission (target_kind, release_id, album_id, field, value);

-- The review queue: pending submissions with how many distinct submitters agree.
create view contrib.review_queue as
select s.*,
       (select count(distinct o.submitter) from contrib.submission o
         where o.target_kind = s.target_kind and o.release_id is not distinct from s.release_id
           and o.album_id is not distinct from s.album_id and o.field = s.field
           and o.value = s.value and o.status in ('pending', 'accepted')) as agreeing_submitters
  from contrib.submission s
 where s.status = 'pending';
