# Open Vinyl

Look up **8.1M vinyl pressings** grouped into **3.94M albums** directly from your agent — free, read-only, and built from Discogs and MusicBrainz CC0 open data with Cover Art Archive links.

No account or API key required (`30 req/min`, `5,000/day` anonymous free tier).

## What's Included

- **Remote MCP Server (`open-vinyl`):** Connects to `https://api.openvinyl.dev/mcp` over Streamable HTTP with **19 read-only tools**:
  - `lookup_barcode` / `batch_lookup_barcodes` — UPC/EAN barcode lookup (including 1980s WEA 11/12-digit UPC fallback, up to 100 barcodes per batch)
  - `lookup_isrc` — resolve up to 50 song ISRCs to vinyl albums
  - `lookup_spotify_albums` — resolve up to 50 Spotify album IDs or URLs to vinyl albums
  - `search_albums` / `batch_match_albums` — artist & title search and batch resolution (up to 25 queries)
  - `discover_albums` — browse popular or recent LPs, singles, and EPs by genre, style, and year
  - `get_album` / `batch_get_albums` — album metadata, Spotify/Discogs/MusicBrainz links, optional tracklist, and batch album lookup (up to 100 IDs)
  - `list_pressings` — filter an album's pressings by country, year, label, format, plant, catalog number, color, or runout with facet counts
  - `find_pressings_by_code` — match catalog numbers and matrix/runout etchings directly to pressings
  - `get_pressing` / `batch_get_pressings` — full pressing details, tracklist, identifiers, manufacturing, derived rules, provenance, and batch Discogs release ID lookup (up to 100 IDs)
  - `search_artists` / `get_artist` / `list_artist_albums` — artist search, summary counts, and cursor-paginated vinyl discography
  - `search_labels` / `get_label` / `list_label_pressings` — record label search, parent/sublabels, and cursor-paginated vinyl catalog
- **Skill (`open-vinyl`):** Guides agents through barcode/runout/facet identification, ISRC/Spotify batch matching, and artist/label traversal.

## Links

- Website: [openvinyl.dev](https://openvinyl.dev)
- Docs: [docs.openvinyl.dev](https://docs.openvinyl.dev)
- Source: [github.com/pooowell/open-vinyl](https://github.com/pooowell/open-vinyl)
- Contact: `hello@openvinyl.dev` · Built by [Tiny Portal LLC](https://tinyportal.studio)
