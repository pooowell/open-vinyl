-- 0015: MusicBrainz ISRCs, vinyl-only catalog.album_isrc bridge, pressing MB link provenance,
-- and extension-free fuzzy text normalization for Discogs <-> MusicBrainz cover matching.

set search_path = musicbrainz;

CREATE TABLE IF NOT EXISTS isrc ( -- replicate (verbose)
    id                  INTEGER NOT NULL,
    recording           INTEGER NOT NULL, -- references recording.id
    isrc                CHAR(12) NOT NULL,
    edits_pending       INTEGER NOT NULL DEFAULT 0,
    created             TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'musicbrainz.isrc'::regclass AND contype = 'p'
    ) THEN
        ALTER TABLE musicbrainz.isrc ADD CONSTRAINT isrc_pkey PRIMARY KEY (id);
    END IF;
END$$;

CREATE INDEX IF NOT EXISTS isrc_recording_idx ON musicbrainz.isrc (recording);
CREATE INDEX IF NOT EXISTS isrc_code_idx ON musicbrainz.isrc (isrc);

set search_path = public;

-- Pure-SQL accent/article/ampersand normalizer (no Postgres extensions required, works on CI & Neon).
CREATE OR REPLACE FUNCTION discogs.norm_fuzzy(raw text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
    SELECT nullif(
        regexp_replace(
            regexp_replace(
                regexp_replace(
                    translate(
                        lower(raw),
                        'áàâäãåāăąçćčďéèêëēĕėęěğíìîïĩīĭįłñńňóòôöõøōŏőŕřśšşťúùûüũūŭůűųýÿźżž',
                        'aaaaaaaaacccdeeeeeeeeegiiiiiiiilnnnooooooooorrssstuuuuuuuuuuyyzzz'
                    ),
                    '\m(the|a|an)\M', '', 'g'
                ),
                '&', ' and ', 'g'
            ),
            '[^a-z0-9]+', '', 'g'
        ),
        ''
    );
$$;

-- Provenance for pressing-level MusicBrainz links: 'musicbrainz' (URL xref) | 'barcode' | 'catno'.
ALTER TABLE catalog.pressing ADD COLUMN IF NOT EXISTS mb_release_source text;

-- Compact vinyl-only ISRC -> catalog.album bridge (published to serving DB; ~1-2 GB).
CREATE TABLE IF NOT EXISTS catalog.album_isrc (
    isrc           text NOT NULL,
    album_id       text NOT NULL,
    recording_gid  uuid NOT NULL,
    track_title    text NOT NULL,
    PRIMARY KEY (isrc, album_id)
);
CREATE INDEX IF NOT EXISTS album_isrc_album_idx ON catalog.album_isrc (album_id);
CREATE INDEX IF NOT EXISTS album_isrc_recording_idx ON catalog.album_isrc (recording_gid);
