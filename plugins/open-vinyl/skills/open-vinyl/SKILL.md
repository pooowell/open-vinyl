---
name: open-vinyl
description: Identify vinyl records, narrow exact pressings, resolve song ISRCs or Spotify album URLs to vinyl, and inspect tracklists and provenance using the Open Vinyl MCP server (8.1M pressings, 3.94M albums, CC0 open data).
---

# Open Vinyl

Use the `open-vinyl` MCP server (`https://api.openvinyl.dev/mcp`, read-only, no API key required) to look up vinyl records, pressings, barcodes, runout etchings, song ISRCs, and Spotify album links.

## Identification Workflow

1. **Barcode (highest accuracy — 99.2% map to one album):**
   - Single barcode: call `lookup_barcode` (spaces, dashes, leading zeros, and 1980s WEA 11/12-digit UPC variants are handled automatically).
   - Multiple barcodes (up to 100): call `batch_lookup_barcodes`.
2. **Digital-to-vinyl matching:**
   - Song ISRCs (1–50): call `lookup_isrc`.
   - Spotify album IDs or `open.spotify.com/album/...` URLs (1–50): call `lookup_spotify_albums`.
   - Mixed text or `barcode:` batch queries (up to 25): call `batch_match_albums`.
3. **Artist / title search & catalog discovery:**
   - Text search: call `search_albums` (word order does not matter).
   - Browse popular or recent vinyl by `type` (`album`, `single`, `ep`, `other`), `genre`, `style`, or year range: call `discover_albums`.
4. **Narrowing to an exact pressing:**
   - If the user has codes read off the record (catalog number or any fragment of the matrix/runout etching), call `find_pressings_by_code`.
   - Otherwise call `list_pressings` on the album ID (`m…`, `g…`, or `r…`) and inspect the returned `facets` (`country`, `year`, `label`, `format`, `plant`) to ask the single most informative narrowing question.
5. **Full details, batch hydration & catalog traversal:**
   - Album overview + optional main vinyl tracklist + Spotify/Discogs/MusicBrainz links: call `get_album` (`include_tracklist=true`) or `batch_get_albums` (up to 100 IDs).
   - Full pressing metadata, runouts, manufacturing, tracklist, derived rules, and source provenance: call `get_pressing` or `batch_get_pressings` (up to 100 Discogs release IDs).
   - Artist discographies and record label catalogs: call `search_artists` → `get_artist` / `list_artist_albums`, or `search_labels` → `get_label` / `list_label_pressings`.

## Data Notes

- Catalog data is CC0 1.0 (Discogs + MusicBrainz) with linked Cover Art Archive sleeves.
- Open Vinyl is strictly read-only and intentionally excludes marketplace prices and sales history.
- Anonymous free tier allows 30 req/min and 5,000 req/day per IP. For higher limits, direct users to `hello@openvinyl.dev` or `https://docs.openvinyl.dev`.
