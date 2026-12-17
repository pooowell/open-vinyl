-- 0016: Catalog discovery indexes (popular / recent / genre / style) and vinyl-only
-- Spotify album ID -> catalog.album bridge derived from MusicBrainz CC0 URL relationships.

-- Fast partial indexes for GET /v1/albums/discover (avoids sequential scans on 3.94M albums)
CREATE INDEX IF NOT EXISTS album_discover_popular_idx
    ON catalog.album (vinyl_versions DESC, id)
    WHERE cover_image_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS album_discover_recent_idx
    ON catalog.album (year DESC, vinyl_versions DESC, id)
    WHERE cover_image_id IS NOT NULL AND year IS NOT NULL;

CREATE INDEX IF NOT EXISTS album_genres_gin_idx
    ON catalog.album USING gin (genres);

CREATE INDEX IF NOT EXISTS album_styles_gin_idx
    ON catalog.album USING gin (styles);

-- Compact vinyl-only Spotify album ID -> catalog.album bridge (published to serving DB)
CREATE TABLE IF NOT EXISTS catalog.album_spotify_id (
    spotify_id  text NOT NULL,
    album_id    text NOT NULL,
    source      text NOT NULL,   -- 'release_group_url' | 'release_url'
    PRIMARY KEY (spotify_id, album_id)
);
CREATE INDEX IF NOT EXISTS album_spotify_id_album_idx ON catalog.album_spotify_id (album_id);
