-- 0004: MusicBrainz tracks and recordings (same source and commit as 0003).
--
-- recording = a distinct audio recording (one per song version, shared across releases)
-- track     = that recording's place on one medium (side), with its printed number ('A1')
-- Used for tracklist matching and as the join to ListenBrainz and AcoustID.

set search_path = musicbrainz;

CREATE TABLE recording ( -- replicate (verbose)
    id                  INTEGER NOT NULL,
    gid                 UUID NOT NULL,
    name                VARCHAR NOT NULL,
    artist_credit       INTEGER NOT NULL, -- references artist_credit.id
    length              INTEGER CHECK (length IS NULL OR length > 0),
    comment             VARCHAR(255) NOT NULL DEFAULT '',
    edits_pending       INTEGER NOT NULL DEFAULT 0 CHECK (edits_pending >= 0),
    last_updated        TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    video               BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE track ( -- replicate (verbose)
    id                  INTEGER NOT NULL,
    gid                 UUID NOT NULL,
    recording           INTEGER NOT NULL, -- references recording.id
    medium              INTEGER NOT NULL, -- references medium.id
    position            INTEGER NOT NULL,
    number              TEXT NOT NULL,
    name                VARCHAR NOT NULL,
    artist_credit       INTEGER NOT NULL, -- references artist_credit.id
    length              INTEGER CHECK (length IS NULL OR length > 0),
    edits_pending       INTEGER NOT NULL DEFAULT 0 CHECK (edits_pending >= 0),
    last_updated        TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    is_data_track       BOOLEAN NOT NULL DEFAULT FALSE
);

ALTER TABLE recording ADD CONSTRAINT recording_pkey PRIMARY KEY (id);
ALTER TABLE track ADD CONSTRAINT track_pkey PRIMARY KEY (id);

set search_path = public;

create unique index on musicbrainz.recording (gid);
create index on musicbrainz.track (medium);
create index on musicbrainz.track (recording);
