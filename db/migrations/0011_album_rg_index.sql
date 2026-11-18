-- /v1/identify maps covers to albums through the MusicBrainz release group.
create index if not exists album_mb_release_group_idx on catalog.album (mb_release_group);
