-- Barcode lookup falls back to MusicBrainz barcodes through this link.
create index if not exists pressing_mb_release_idx on catalog.pressing (mb_release) where mb_release is not null;
