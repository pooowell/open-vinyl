-- 0017: Release type classification ('album' | 'single' | 'ep' | 'other') on catalog.album
-- derived from MusicBrainz release_group.type + Discogs main pressing format descriptions,
-- plus partial indexes for fast type-filtered GET /v1/albums/discover queries.

ALTER TABLE catalog.album
    ADD COLUMN IF NOT EXISTS release_type text NOT NULL DEFAULT 'other';

CREATE INDEX IF NOT EXISTS album_discover_popular_type_idx
    ON catalog.album (release_type, vinyl_versions DESC, id)
    WHERE cover_image_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS album_discover_recent_type_idx
    ON catalog.album (release_type, year DESC, vinyl_versions DESC, id)
    WHERE cover_image_id IS NOT NULL AND year IS NOT NULL;
