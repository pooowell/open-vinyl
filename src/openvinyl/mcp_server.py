"""Open Vinyl as an MCP server, so agents can look records up directly.

Mounted on the API at /mcp (streamable HTTP, stateless, JSON responses). Each tool calls the same
function as its REST endpoint and returns the same JSON, so the REST docs describe the results.
Authentication and rate limits are the API's: send `Authorization: Bearer ov_live_…`.

Connect from Claude Code:
    claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp \\
        --header "Authorization: Bearer $OPEN_VINYL_KEY"
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

import psycopg
from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import ToolAnnotations
from psycopg_pool import PoolTimeout
from pydantic import Field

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
        except (psycopg.OperationalError, PoolTimeout) as exc:
            detail = f"{type(exc).__name__}: {str(exc)[:180]}"
            telemetry.record_error("db_unavailable", detail)
            telemetry.record_mcp_tool(tool_name, is_error=True, error_detail=f"503: {detail}")
            raise ToolError("503: Catalog database is temporarily unavailable. Please retry in a moment.") from None

    @server.tool(title="Look up a barcode", annotations=READ_ONLY_ANNOTATIONS)
    def lookup_barcode(
        barcode: Annotated[str, Field(min_length=8, description="UPC/EAN barcode printed on the record sleeve (8–14 digits; spaces, dashes, and leading zeros are accepted).")],
    ) -> dict[str, Any]:
        """Find the album for a UPC/EAN barcode printed on a record (spaces and dashes are fine).

        Returns `match` (one_pressing, one_album, several_albums or none) and album cards; each album
        carries the pressings that have this barcode. 99% of barcodes land on a single album."""
        return call("lookup_barcode", api.albums, q=None, barcode=barcode, isrc=None, spotify_id=None, limit=20)

    @server.tool(title="Look up ISRCs", annotations=READ_ONLY_ANNOTATIONS)
    def lookup_isrc(
        isrcs: Annotated[list[str], Field(min_length=1, max_length=50, description="1 to 50 12-character song ISRCs (e.g. ['USUM71502498']).")],
    ) -> dict[str, Any]:
        """Resolve 1 to 50 song ISRCs (e.g. ['USUM71502498']) to vinyl album cards and MusicBrainz recording IDs."""
        return call("lookup_isrc", api.albums, q=None, barcode=None, isrc=",".join(isrcs[:50]), spotify_id=None, limit=20)

    @server.tool(title="Look up Spotify album IDs", annotations=READ_ONLY_ANNOTATIONS)
    def lookup_spotify_albums(
        spotify_ids: Annotated[list[str], Field(min_length=1, max_length=50, description="1 to 50 22-character Spotify album IDs or open.spotify.com/album/... URLs.")],
    ) -> dict[str, Any]:
        """Resolve 1 to 50 Spotify album IDs (or open.spotify.com/album/... URLs) to vinyl album cards via MusicBrainz CC0 links."""
        return call("lookup_spotify_albums", api.albums, q=None, barcode=None, isrc=None, spotify_id=",".join(spotify_ids[:50]), limit=20)

    @server.tool(title="Search albums", annotations=READ_ONLY_ANNOTATIONS)
    def search_albums(
        query: Annotated[str, Field(min_length=2, description="Artist and/or album title in any order, at least 2 characters (e.g. 'radiohead amnesiac').")],
        limit: Annotated[int, Field(ge=1, le=50, description="Maximum number of album results to return (1–50).")] = 10,
    ) -> dict[str, Any]:
        """Find albums by artist and/or title, in any order (e.g. "radiohead amnesiac")."""
        return call("search_albums", api.albums, q=query, barcode=None, isrc=None, spotify_id=None, limit=max(1, min(limit, 50)))

    @server.tool(title="Discover vinyl albums", annotations=READ_ONLY_ANNOTATIONS)
    def discover_albums(
        sort: Annotated[Literal["popular", "recent"], Field(description="Sort order: 'popular' (most vinyl pressings) or 'recent' (newest releases).")] = "popular",
        type: Annotated[list[Literal["album", "single", "ep", "other"]] | None, Field(description="Filter by release type(s) (matches any): 'album', 'single', 'ep', or 'other'.")] = None,
        genre: Annotated[list[str] | None, Field(description="Filter by Discogs genre(s), e.g. ['Jazz', 'Electronic'] (matches any, up to 10).")] = None,
        style: Annotated[list[str] | None, Field(description="Filter by Discogs style(s), e.g. ['Hard Bop', 'Shoegaze'] (matches any, up to 10).")] = None,
        year_min: Annotated[int | None, Field(ge=1880, le=2100, description="Earliest release year to include (inclusive, 1880–2100).")] = None,
        year_max: Annotated[int | None, Field(ge=1880, le=2100, description="Latest release year to include (inclusive, 1880–2100).")] = None,
        has_cover: Annotated[bool, Field(description="When true, only return albums with a verified Cover Art Archive front cover.")] = True,
        limit: Annotated[int, Field(ge=1, le=100, description="Maximum number of albums to return (1–100).")] = 20,
        offset: Annotated[int, Field(ge=0, le=5000, description="Number of results to skip for pagination (0–5000).")] = 0,
    ) -> dict[str, Any]:
        """Browse vinyl albums by catalog popularity (`popular`) or release recency (`recent`), optionally filtered by release type (`album`, `single`, `ep`, `other`), genre, style, and years."""
        return call("discover_albums", api.discover_albums, sort="recent" if sort == "recent" else "popular",
                    type=type or [], genre=genre or [], style=style or [], year_min=year_min, year_max=year_max,
                    has_cover=has_cover, limit=max(1, min(limit, 100)), offset=max(0, offset))

    @server.tool(title="Batch match albums", annotations=READ_ONLY_ANNOTATIONS)
    def batch_match_albums(
        queries: Annotated[list[str], Field(min_length=1, max_length=25, description="1 to 25 queries, each either 'Artist Title' text or 'barcode:<digits>' (e.g. 'barcode:012345678901').")],
        per_query: Annotated[int, Field(ge=1, le=5, description="Maximum candidate albums returned per query (1–5).")] = 3,
    ) -> dict[str, Any]:
        """Resolve up to 25 album queries ('Artist Title' or 'barcode:012345678901') in a single call."""
        return call("batch_match_albums", api.match_albums, q=queries[:25], per_query=max(1, min(per_query, 5)))

    @server.tool(title="Batch look up barcodes", annotations=READ_ONLY_ANNOTATIONS)
    def batch_lookup_barcodes(
        barcodes: Annotated[list[str], Field(min_length=1, max_length=100, description="1 to 100 UPC/EAN barcodes (8–14 digits each; spaces and dashes are accepted).")],
        include_pressings: Annotated[bool, Field(description="When true, include the matched pressings under each album; set false for compact album-only cards.")] = True,
    ) -> dict[str, Any]:
        """Resolve 1 to 100 UPC/EAN barcodes in one call, returning per-barcode match specificity and matched pressings."""
        return call("batch_lookup_barcodes", api.batch_barcodes, req=api.BarcodeBatchRequest(barcodes=barcodes[:100], include_pressings=include_pressings))

    @server.tool(title="Batch get albums", annotations=READ_ONLY_ANNOTATIONS)
    def batch_get_albums(
        album_ids: Annotated[list[str], Field(min_length=1, max_length=100, description="1 to 100 Open Vinyl album IDs ('m<id>' Discogs master, 'g<id>' grouped, 'r<id>' single release) or bare numeric Discogs master IDs.")],
        include_tracklist: Annotated[bool, Field(description="When true, embed each album's main vinyl pressing tracklist in the response.")] = False,
    ) -> dict[str, Any]:
        """Fetch 1 to 100 albums in one call by Open Vinyl album ID (m…, g…, r…) or Discogs master ID, returning `found` and `not_found`."""
        return call("batch_get_albums", api.batch_albums, req=api.AlbumBatchRequest(
            ids=album_ids[:100], include=["tracklist"] if include_tracklist else [],
        ))

    @server.tool(title="Batch get pressings", annotations=READ_ONLY_ANNOTATIONS)
    def batch_get_pressings(
        release_ids: Annotated[list[int], Field(min_length=1, max_length=100, description="1 to 100 positive integer Discogs release IDs (e.g. [367104]).")],
        include: Annotated[list[Literal["tracklist", "identifiers", "manufacturing", "derived"]] | None, Field(description="Optional deep fields to embed per pressing: 'tracklist', 'identifiers', 'manufacturing', and/or 'derived'.")] = None,
    ) -> dict[str, Any]:
        """Fetch 1 to 100 vinyl pressings in one call by Discogs release ID, returning `found` and `not_found`. Optional `include`: tracklist, identifiers, manufacturing, derived."""
        allowed = {"tracklist", "identifiers", "manufacturing", "derived"}
        inc = [i for i in (include or []) if i in allowed]
        return call("batch_get_pressings", api.batch_pressings, req=api.PressingBatchRequest(
            ids=release_ids[:100], include=inc,
        ))

    @server.tool(title="Get an album", annotations=READ_ONLY_ANNOTATIONS)
    def get_album(
        album_id: Annotated[str, Field(min_length=2, description="Open Vinyl album ID: 'm<id>' (Discogs master, e.g. 'm10362'), 'g<id>' (grouped by Open Vinyl), or 'r<id>' (single release).")],
        include_tracklist: Annotated[bool, Field(description="When true, embed the album's main vinyl pressing tracklist in the response.")] = False,
    ) -> dict[str, Any]:
        """One album: title, artist, year, cover, genres, ids in other catalogs, links, and optionally its main vinyl tracklist."""
        return call("get_album", api.album, album_id=album_id, include=["tracklist"] if include_tracklist else [])

    @server.tool(title="List an album's pressings", annotations=READ_ONLY_ANNOTATIONS)
    def list_pressings(
        album_id: Annotated[str, Field(min_length=2, description="Open Vinyl album ID ('m<id>', 'g<id>', or 'r<id>', e.g. 'm10362').")],
        country: Annotated[str | None, Field(description="Exact country name to filter by (e.g. 'US', 'UK', 'Japan'), as shown in the country facet.")] = None,
        year: Annotated[int | None, Field(ge=1880, le=2100, description="Exact pressing release year to filter by (e.g. 1973).")] = None,
        label: Annotated[str | None, Field(description="Exact record label name to filter by (e.g. 'Harvest'), as shown in the label facet.")] = None,
        format: Annotated[list[str] | None, Field(description="Format descriptions that must all apply to a pressing (e.g. ['LP', 'Reissue']), as shown in the format facet.")] = None,
        plant: Annotated[str | None, Field(description="Exact pressing plant name to filter by, as shown in the plant facet.")] = None,
        catno: Annotated[str | None, Field(description="Catalog number printed on the spine or center label (e.g. 'SHVL 804').")] = None,
        runout: Annotated[str | None, Field(min_length=2, description="Any fragment of the matrix/runout etching near the center label (at least 2 alphanumeric characters, e.g. 'STERLING').")] = None,
        colored: Annotated[bool | None, Field(description="True for colored vinyl pressings only, false for standard/unspecified black vinyl, or omit for all.")] = None,
        color: Annotated[str | None, Field(min_length=2, max_length=40, description="Color keyword matched against format text (e.g. 'blue', 'splatter', 'clear').")] = None,
        limit: Annotated[int, Field(ge=1, le=100, description="Maximum number of pressings to return (1–100).")] = 25,
        offset: Annotated[int, Field(ge=0, description="Number of pressings to skip for pagination (0 or greater).")] = 0,
    ) -> dict[str, Any]:
        """An album's vinyl pressings, filtered, with facet counts for country, year, label, format and plant.

        Use the facets to decide what to ask the user next. `format` values must all apply (e.g. ["LP", "Reissue"])."""
        return call("list_pressings", api.album_pressings, album_id=album_id, country=country, year=year, label=label,
                    format=format or [], plant=plant, catno=catno, runout=runout, colored=colored, color=color,
                    limit=max(1, min(limit, 100)), offset=max(0, offset))

    @server.tool(title="Find pressings by code", annotations=READ_ONLY_ANNOTATIONS)
    def find_pressings_by_code(
        barcode: Annotated[str | None, Field(description="UPC/EAN barcode printed on the sleeve (spaces and dashes are fine). Provide at least one of barcode, catno, or runout.")] = None,
        catno: Annotated[str | None, Field(description="Catalog number from the spine or center label (e.g. 'SMAS-11163'). Provide at least one of barcode, catno, or runout.")] = None,
        runout: Annotated[str | None, Field(description="Any fragment of the matrix/runout etching near the center label (at least 4 alphanumeric characters when searched alone, e.g. 'SHVL 804 A-2').")] = None,
        label: Annotated[str | None, Field(description="Optional record label name to confirm or re-rank matches.")] = None,
        country: Annotated[str | None, Field(description="Optional pressing country (e.g. 'US', 'UK') to break ties.")] = None,
        year: Annotated[int | None, Field(ge=1880, le=2100, description="Optional release year to break ties.")] = None,
    ) -> dict[str, Any]:
        """Codes read off a record (catalog number, any fragment of the runout etching, barcode) to candidate
        pressings, scored by which fields matched. Add label, country or year to break ties."""
        return call("find_pressings_by_code", api.search, barcode=barcode, catno=catno, runout=runout, label=label, artist=None,
                    title=None, country=country, year=year, limit=10)

    @server.tool(title="Get a pressing", annotations=READ_ONLY_ANNOTATIONS)
    def get_pressing(
        release_id: Annotated[int, Field(ge=1, description="Positive integer Discogs release ID for the pressing (e.g. 367104).")],
    ) -> dict[str, Any]:
        """Everything about one pressing (a Discogs release id): labels, formats, barcodes, runouts,
        manufacturing, tracklist, derived values with their rules, and provenance."""
        return call("get_pressing", api.pressing, release_id=release_id)

    @server.tool(title="Search vinyl artists", annotations=READ_ONLY_ANNOTATIONS)
    def search_artists(
        query: Annotated[str, Field(min_length=2, description="Artist name to search for (at least 2 characters, e.g. 'Miles Davis').")],
        limit: Annotated[int, Field(ge=1, le=50, description="Maximum number of artist results to return (1–50).")] = 10,
    ) -> dict[str, Any]:
        """Search vinyl artists by name, ranked by similarity and album count."""
        return call("search_artists", api.search_artists, q=query, limit=max(1, min(limit, 50)))

    @server.tool(title="Get a vinyl artist", annotations=READ_ONLY_ANNOTATIONS)
    def get_artist(
        artist_id: Annotated[int, Field(ge=1, description="Positive integer Discogs artist ID (from search_artists or album responses).")],
    ) -> dict[str, Any]:
        """Get one artist by Discogs artist ID, including vinyl album and pressing counts."""
        return call("get_artist", api.get_artist, artist_id=artist_id)

    @server.tool(title="List an artist's vinyl albums", annotations=READ_ONLY_ANNOTATIONS)
    def list_artist_albums(
        artist_id: Annotated[int, Field(ge=1, description="Positive integer Discogs artist ID.")],
        sort: Annotated[Literal["popular", "year_desc", "year_asc"], Field(description="Sort order: 'popular' (most pressings), 'year_desc' (newest first), or 'year_asc' (oldest first).")] = "popular",
        type: Annotated[list[Literal["album", "single", "ep", "other"]] | None, Field(description="Filter by release type(s) (matches any): 'album', 'single', 'ep', or 'other'.")] = None,
        genre: Annotated[list[str] | None, Field(description="Filter by Discogs genre(s), e.g. ['Jazz', 'Rock'] (matches any, up to 10).")] = None,
        year_min: Annotated[int | None, Field(ge=1880, le=2100, description="Earliest release year to include (inclusive, 1880–2100).")] = None,
        year_max: Annotated[int | None, Field(ge=1880, le=2100, description="Latest release year to include (inclusive, 1880–2100).")] = None,
        limit: Annotated[int, Field(ge=1, le=100, description="Maximum number of albums to return per page (1–100).")] = 25,
        cursor: Annotated[str | None, Field(description="Opaque pagination cursor returned as `next_cursor` by a previous call.")] = None,
    ) -> dict[str, Any]:
        """Browse an artist's vinyl discography with cursor pagination and filters (type, genre, year range)."""
        valid_sort = sort if sort in ("popular", "year_desc", "year_asc") else "popular"
        return call("list_artist_albums", api.artist_albums, artist_id=artist_id, sort=valid_sort,
                    type=type or [], genre=genre or [], year_min=year_min, year_max=year_max,
                    limit=max(1, min(limit, 100)), cursor=cursor)

    @server.tool(title="Search vinyl labels", annotations=READ_ONLY_ANNOTATIONS)
    def search_labels(
        query: Annotated[str, Field(min_length=2, description="Record label name to search for (at least 2 characters, e.g. 'Blue Note').")],
        limit: Annotated[int, Field(ge=1, le=50, description="Maximum number of label results to return (1–50).")] = 10,
    ) -> dict[str, Any]:
        """Search record labels by name (e.g. 'Blue Note'), ranked by similarity and vinyl pressing count."""
        return call("search_labels", api.search_labels, q=query, limit=max(1, min(limit, 50)))

    @server.tool(title="Get a vinyl label", annotations=READ_ONLY_ANNOTATIONS)
    def get_label(
        label_id: Annotated[int, Field(ge=1, description="Positive integer Discogs label ID (from search_labels or pressing responses).")],
    ) -> dict[str, Any]:
        """Get one record label by Discogs label ID, including vinyl pressing count, parent label, and sublabels."""
        return call("get_label", api.get_label, label_id=label_id)

    @server.tool(title="List a label's vinyl pressings", annotations=READ_ONLY_ANNOTATIONS)
    def list_label_pressings(
        label_id: Annotated[int, Field(ge=1, description="Positive integer Discogs label ID.")],
        country: Annotated[str | None, Field(description="Exact pressing country to filter by (e.g. 'US', 'UK', 'Japan').")] = None,
        year: Annotated[int | None, Field(ge=1880, le=2100, description="Exact pressing release year to filter by (e.g. 1965).")] = None,
        year_min: Annotated[int | None, Field(ge=1880, le=2100, description="Earliest pressing year to include (inclusive, 1880–2100).")] = None,
        year_max: Annotated[int | None, Field(ge=1880, le=2100, description="Latest pressing year to include (inclusive, 1880–2100).")] = None,
        format: Annotated[list[str] | None, Field(description="Format descriptions that must all apply to a pressing (e.g. ['LP', 'Reissue']).")] = None,
        colored: Annotated[bool | None, Field(description="True for colored vinyl pressings only, false for standard/unspecified black vinyl, or omit for all.")] = None,
        color: Annotated[str | None, Field(min_length=2, max_length=40, description="Color keyword matched against format text (e.g. 'blue', 'splatter', 'clear').")] = None,
        sort: Annotated[Literal["year_asc", "year_desc", "id"], Field(description="Sort order: 'year_asc' (oldest first), 'year_desc' (newest first), or 'id' (Discogs release ID).")] = "year_asc",
        limit: Annotated[int, Field(ge=1, le=100, description="Maximum number of pressings to return per page (1–100).")] = 25,
        cursor: Annotated[str | None, Field(description="Opaque pagination cursor returned as `next_cursor` by a previous call.")] = None,
    ) -> dict[str, Any]:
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
