# Open Vinyl

Look up **8.1M vinyl pressings** grouped into **3.94M albums** directly from your agent — free, read-only, and built from Discogs and MusicBrainz CC0 open data with Cover Art Archive links.

No account or API key required (30 req/min, 5,000/day anonymous free tier).

## What's Included

- **Remote MCP Server (`open-vinyl`):** Connects to `https://api.openvinyl.dev/mcp` over Streamable HTTP with 11 read-only tools:
  - `lookup_barcode` / `batch_lookup_barcodes` — UPC/EAN barcode lookup (including 1980s WEA 11/12-digit UPC fallback)
  - `lookup_isrc` — resolve up to 50 song ISRCs to vinyl albums
  - `lookup_spotify_albums` — resolve up to 50 Spotify album IDs or URLs to vinyl albums
  - `search_albums` / `batch_match_albums` — artist & title search and batch resolution
  - `discover_albums` — browse popular or recent LPs, singles, and EPs by genre, style, and year
  - `get_album` — album metadata, Spotify/Discogs/MusicBrainz links, and optional tracklist
  - `list_pressings` — filter an album's pressings by country, year, label, format, plant, catalog number, or runout with facet counts
  - `find_pressings_by_code` — match catalog numbers and matrix/runout etchings directly to pressings
  - `get_pressing` — full pressing details, tracklist, derived rules, and source provenance
- **Skill (`open-vinyl`):** Guides agents through the two-step barcode/runout/facet identification flow and ISRC/Spotify batch matching.

## Links

- Website: [openvinyl.dev](https://openvinyl.dev)
- Docs: [docs.openvinyl.dev](https://docs.openvinyl.dev)
- Source: [github.com/pooowell/open-vinyl](https://github.com/pooowell/open-vinyl)
- Contact: `hello@openvinyl.dev` · Built by [Tiny Portal LLC](https://tinyportal.studio)
