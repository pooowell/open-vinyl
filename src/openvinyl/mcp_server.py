"""Open Vinyl as an MCP server, so agents can look records up directly.

Mounted on the API at /mcp (streamable HTTP, stateless, JSON responses). Each tool calls the same
function as its REST endpoint and returns the same JSON, so the REST docs describe the results.
Authentication and rate limits are the API's: send `Authorization: Bearer ov_live_…`.

Connect from Claude Code:
    claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp \\
        --header "Authorization: Bearer $OPEN_VINYL_KEY"
"""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import ToolAnnotations

from openvinyl import telemetry

READ_ONLY_ANNOTATIONS = ToolAnnotations(
    readOnlyHint=True,
    destructiveHint=False,
    idempotentHint=True,
    openWorldHint=False,
)

INSTRUCTIONS = """Open Vinyl is an open catalog of 8.1M vinyl pressings grouped into 3.9M albums.

When the user first works with these tools, or asks what you can do with them, open with a short
introduction (three or four lines, no tool calls yet): you can identify any vinyl record from its
barcode, artist and title, catalog number or the runout etched near the label; narrow an album down to
the exact pressing they own; and pull up its tracklist and details. Then ask what record they have.

How to identify a record:
1. If there's a barcode (on the back cover), call lookup_barcode. It is the most reliable input.
2. Otherwise call search_albums with the artist and title.
3. To find the exact pressing, call list_pressings with filters (country, year, label, format) and
   use the returned facets to ask the user the question that narrows the list most. Codes read off
   the record (catalog number, runout etching) go to find_pressings_by_code.
4. get_pressing returns everything about one pressing, including tracklist and where each value came from.

Album ids look like m10362 (Discogs master), g… (grouped by Open Vinyl) or r… (single version).
Pressing ids are Discogs release ids."""


def build(api: Any) -> MCPServer:
    """Create the MCP server. `api` is the openvinyl.api module (passed in to avoid a circular import)."""
    server = MCPServer(name="Open Vinyl", title="Open Vinyl", instructions=INSTRUCTIONS,
                       website_url="https://openvinyl.dev", version=api.app.version)

    def call(tool_name: str, fn, **kwargs) -> dict[str, Any]:
        try:
            out = jsonable_encoder(fn(**kwargs))
            count: int | None = None
            if isinstance(out, dict):
                if "matched" in out and isinstance(out["matched"], int):
                    count = out["matched"]
                elif "count" in out and isinstance(out["count"], int):
                    count = out["count"]
                elif "total" in out and isinstance(out["total"], int):
                    count = out["total"]
                elif "id" in out:
                    count = 1
            telemetry.record_mcp_tool(tool_name, is_error=False, result_count=count)
            return out
        except HTTPException as e:  # an API error becomes a tool error (isError) the agent can read
            telemetry.record_mcp_tool(tool_name, is_error=True, error_detail=f"{e.status_code}: {e.detail}")
            raise ToolError(f"{e.status_code}: {e.detail}") from None

    @server.tool(title="Look up a barcode", annotations=READ_ONLY_ANNOTATIONS)
    def lookup_barcode(barcode: str) -> dict[str, Any]:
        """Find the album for a UPC/EAN barcode printed on a record (spaces and dashes are fine).

        Returns `match` (one_pressing, one_album, several_albums or none) and album cards; each album
        carries the pressings that have this barcode. 99% of barcodes land on a single album."""
        return call("lookup_barcode", api.albums, q=None, barcode=barcode, isrc=None, spotify_id=None, limit=20)

    @server.tool(title="Look up ISRCs", annotations=READ_ONLY_ANNOTATIONS)
    def lookup_isrc(isrcs: list[str]) -> dict[str, Any]:
        """Resolve 1 to 50 song ISRCs (e.g. ['USUM71502498']) to vinyl album cards and MusicBrainz recording IDs."""
        return call("lookup_isrc", api.albums, q=None, barcode=None, isrc=",".join(isrcs[:50]), spotify_id=None, limit=20)

    @server.tool(title="Look up Spotify album IDs", annotations=READ_ONLY_ANNOTATIONS)
    def lookup_spotify_albums(spotify_ids: list[str]) -> dict[str, Any]:
        """Resolve 1 to 50 Spotify album IDs (or open.spotify.com/album/... URLs) to vinyl album cards via MusicBrainz CC0 links."""
        return call("lookup_spotify_albums", api.albums, q=None, barcode=None, isrc=None, spotify_id=",".join(spotify_ids[:50]), limit=20)

    @server.tool(title="Search albums", annotations=READ_ONLY_ANNOTATIONS)
    def search_albums(query: str, limit: int = 10) -> dict[str, Any]:
        """Find albums by artist and/or title, in any order (e.g. "radiohead amnesiac")."""
        return call("search_albums", api.albums, q=query, barcode=None, isrc=None, spotify_id=None, limit=min(limit, 50))

    @server.tool(title="Discover vinyl albums", annotations=READ_ONLY_ANNOTATIONS)
    def discover_albums(sort: str = "popular", type: list[str] | None = None,
                        genre: list[str] | None = None, style: list[str] | None = None,
                        year_min: int | None = None, year_max: int | None = None,
                        has_cover: bool = True, limit: int = 20, offset: int = 0) -> dict[str, Any]:
        """Browse vinyl albums by catalog popularity (`popular`) or release recency (`recent`), optionally filtered by release type (`album`, `single`, `ep`, `other`), genre, style, and years."""
        return call("discover_albums", api.discover_albums, sort="recent" if sort == "recent" else "popular",
                    type=type or [], genre=genre or [], style=style or [], year_min=year_min, year_max=year_max,
                    has_cover=has_cover, limit=max(1, min(limit, 100)), offset=max(0, offset))

    @server.tool(title="Batch match albums", annotations=READ_ONLY_ANNOTATIONS)
    def batch_match_albums(queries: list[str], per_query: int = 3) -> dict[str, Any]:
        """Resolve up to 25 album queries ('Artist Title' or 'barcode:012345678901') in a single call."""
        return call("batch_match_albums", api.match_albums, q=queries[:25], per_query=max(1, min(per_query, 5)))

    @server.tool(title="Batch look up barcodes", annotations=READ_ONLY_ANNOTATIONS)
    def batch_lookup_barcodes(barcodes: list[str], include_pressings: bool = True) -> dict[str, Any]:
        """Resolve 1 to 100 UPC/EAN barcodes in one call, returning per-barcode match specificity and matched pressings."""
        return call("batch_lookup_barcodes", api.batch_barcodes, req=api.BarcodeBatchRequest(barcodes=barcodes[:100], include_pressings=include_pressings))

    @server.tool(title="Batch get albums", annotations=READ_ONLY_ANNOTATIONS)
    def batch_get_albums(album_ids: list[str], include_tracklist: bool = False) -> dict[str, Any]:
        """Fetch 1 to 100 albums in one call by Open Vinyl album ID (m…, g…, r…) or Discogs master ID, returning `found` and `not_found`."""
        return call("batch_get_albums", api.batch_albums, req=api.AlbumBatchRequest(
            ids=album_ids[:100], include=["tracklist"] if include_tracklist else [],
        ))

    @server.tool(title="Batch get pressings", annotations=READ_ONLY_ANNOTATIONS)
    def batch_get_pressings(release_ids: list[int], include: list[str] | None = None) -> dict[str, Any]:
        """Fetch 1 to 100 vinyl pressings in one call by Discogs release ID, returning `found` and `not_found`. Optional `include`: tracklist, identifiers, manufacturing, derived."""
        allowed = {"tracklist", "identifiers", "manufacturing", "derived"}
        inc = [i for i in (include or []) if i in allowed]
        return call("batch_get_pressings", api.batch_pressings, req=api.PressingBatchRequest(
            ids=release_ids[:100], include=inc,
        ))

    @server.tool(title="Get an album", annotations=READ_ONLY_ANNOTATIONS)
    def get_album(album_id: str, include_tracklist: bool = False) -> dict[str, Any]:
        """One album: title, artist, year, cover, genres, ids in other catalogs, links, and optionally its main vinyl tracklist."""
        return call("get_album", api.album, album_id=album_id, include=["tracklist"] if include_tracklist else [])

    @server.tool(title="List an album's pressings", annotations=READ_ONLY_ANNOTATIONS)
    def list_pressings(album_id: str, country: str | None = None, year: int | None = None,
                       label: str | None = None, format: list[str] | None = None, plant: str | None = None,
                       catno: str | None = None, runout: str | None = None,
                       colored: bool | None = None, color: str | None = None,
                       limit: int = 25, offset: int = 0) -> dict[str, Any]:
        """An album's vinyl pressings, filtered, with facet counts for country, year, label, format and plant.

        Use the facets to decide what to ask the user next. `format` values must all apply (e.g. ["LP", "Reissue"])."""
        return call("list_pressings", api.album_pressings, album_id=album_id, country=country, year=year, label=label,
                    format=format or [], plant=plant, catno=catno, runout=runout, colored=colored, color=color,
                    limit=max(1, min(limit, 100)), offset=max(0, offset))

    @server.tool(title="Find pressings by code", annotations=READ_ONLY_ANNOTATIONS)
    def find_pressings_by_code(barcode: str | None = None, catno: str | None = None, runout: str | None = None,
                               label: str | None = None, country: str | None = None,
                               year: int | None = None) -> dict[str, Any]:
        """Codes read off a record (catalog number, any fragment of the runout etching, barcode) to candidate
        pressings, scored by which fields matched. Add label, country or year to break ties."""
        return call("find_pressings_by_code", api.search, barcode=barcode, catno=catno, runout=runout, label=label, artist=None,
                    title=None, country=country, year=year, limit=10)

    @server.tool(title="Get a pressing", annotations=READ_ONLY_ANNOTATIONS)
    def get_pressing(release_id: int) -> dict[str, Any]:
        """Everything about one pressing (a Discogs release id): labels, formats, barcodes, runouts,
        manufacturing, tracklist, derived values with their rules, and provenance."""
        return call("get_pressing", api.pressing, release_id=release_id)

    @server.tool(title="Search vinyl artists", annotations=READ_ONLY_ANNOTATIONS)
    def search_artists(query: str, limit: int = 10) -> dict[str, Any]:
        """Search vinyl artists by name, ranked by similarity and album count."""
        return call("search_artists", api.search_artists, q=query, limit=max(1, min(limit, 50)))

    @server.tool(title="Get a vinyl artist", annotations=READ_ONLY_ANNOTATIONS)
    def get_artist(artist_id: int) -> dict[str, Any]:
        """Get one artist by Discogs artist ID, including vinyl album and pressing counts."""
        return call("get_artist", api.get_artist, artist_id=artist_id)

    @server.tool(title="List an artist's vinyl albums", annotations=READ_ONLY_ANNOTATIONS)
    def list_artist_albums(artist_id: int, sort: str = "popular", type: list[str] | None = None,
                           genre: list[str] | None = None, year_min: int | None = None,
                           year_max: int | None = None, limit: int = 25, cursor: str | None = None) -> dict[str, Any]:
        """Browse an artist's vinyl discography with cursor pagination and filters (type, genre, year range)."""
        valid_sort = sort if sort in ("popular", "year_desc", "year_asc") else "popular"
        return call("list_artist_albums", api.artist_albums, artist_id=artist_id, sort=valid_sort,
                    type=type or [], genre=genre or [], year_min=year_min, year_max=year_max,
                    limit=max(1, min(limit, 100)), cursor=cursor)

    @server.tool(title="Search vinyl labels", annotations=READ_ONLY_ANNOTATIONS)
    def search_labels(query: str, limit: int = 10) -> dict[str, Any]:
        """Search record labels by name (e.g. 'Blue Note'), ranked by similarity and vinyl pressing count."""
        return call("search_labels", api.search_labels, q=query, limit=max(1, min(limit, 50)))

    @server.tool(title="Get a vinyl label", annotations=READ_ONLY_ANNOTATIONS)
    def get_label(label_id: int) -> dict[str, Any]:
        """Get one record label by Discogs label ID, including vinyl pressing count, parent label, and sublabels."""
        return call("get_label", api.get_label, label_id=label_id)

    @server.tool(title="List a label's vinyl pressings", annotations=READ_ONLY_ANNOTATIONS)
    def list_label_pressings(label_id: int, country: str | None = None, year: int | None = None,
                             year_min: int | None = None, year_max: int | None = None,
                             format: list[str] | None = None, colored: bool | None = None,
                             color: str | None = None, sort: str = "year_asc",
                             limit: int = 25, cursor: str | None = None) -> dict[str, Any]:
        """Browse a label's vinyl catalog with cursor pagination and filters (country, year, format, colored, color)."""
        valid_sort = sort if sort in ("year_asc", "year_desc", "id") else "year_asc"
        return call("list_label_pressings", api.label_pressings, label_id=label_id, country=country, year=year,
                    year_min=year_min, year_max=year_max, format=format or [], colored=colored, color=color,
                    sort=valid_sort, limit=max(1, min(limit, 100)), cursor=cursor)

    @server.prompt(name="start", title="What can Open Vinyl do?",
                   description="Have the assistant introduce what it can do with Open Vinyl.")
    def start() -> str:
        return ("Briefly introduce what you can do with the Open Vinyl tools: identify a vinyl record from its "
                "barcode, artist and title, catalog number or runout etching; narrow an album to the exact pressing; "
                "and show its tracklist and details. Keep it to three or four lines, then ask what record I have.")

    return server


def _env_list(name: str, default: list[str]) -> list[str]:
    import os

    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    return [v.strip() for v in raw.split(",") if v.strip()]


def http_app(server: MCPServer):
    """Streamable HTTP app serving /mcp. Hosts are listed explicitly: the SDK's default only accepts localhost."""
    import os

    default_hosts = ["api.openvinyl.dev", "qa-api.openvinyl.dev", "127.0.0.1:*", "localhost:*"]
    if vercel_url := os.environ.get("VERCEL_URL", "").strip():
        default_hosts.append(vercel_url)
    if vercel_branch_url := os.environ.get("VERCEL_BRANCH_URL", "").strip():
        default_hosts.append(vercel_branch_url)
    hosts = _env_list("MCP_ALLOWED_HOSTS", default_hosts)
    origins = _env_list("MCP_ALLOWED_ORIGINS", [
        "https://openvinyl.dev", "https://qa.openvinyl.dev", "https://docs.openvinyl.dev",
        "http://127.0.0.1:*", "http://localhost:*",
    ])
    return server.streamable_http_app(
        streamable_http_path="/mcp",
        stateless_http=True,
        json_response=True,
        transport_security=TransportSecuritySettings(
            enable_dns_rebinding_protection=True,
            allowed_hosts=hosts,
            allowed_origins=origins,
        ),
    )
