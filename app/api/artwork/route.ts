import { createHash } from "node:crypto";
import { z } from "zod";
import { apiError, ApiError, json, readJson, sameOrigin } from "@/lib/api";
import { getDb } from "@/lib/db";
import { requestBudget } from "@/lib/request-budget";
import { approvedArtwork, exactReleaseGroup } from "@/lib/artwork";
const agent =
  "VinylDestination/1.0 (https://vinyl-destination.prollynothing.xyz)";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { artist, title, kind } = z
      .object({
        artist: z.string().trim().min(1).max(200),
        title: z.string().trim().min(1).max(200),
        kind: z.enum(["Album", "Single", "EP"]).optional(),
      })
      .parse(await readJson(request, 1500));
    const key = createHash("sha256")
        .update(
          `v2\n${artist.toLowerCase()}\n${title.toLowerCase()}\n${kind || ""}`,
        )
        .digest("hex"),
      db = getDb();
    const { rows } = await db.query(
      "SELECT data FROM vinyl_artwork_cache WHERE key=$1 AND checked_at>now()-interval '5 hours'",
      [key],
    );
    if (rows.length) return json({ artwork: rows[0].data, cached: true });
    await requestBudget(request, "artwork", 30, 60);
    // One shared slot per 1.1 seconds across all server instances, without queuing work.
    const slot = await db.query(
      "INSERT INTO vinyl_api_budgets(bucket,window_id,count) VALUES('musicbrainz', $1,1) ON CONFLICT(bucket) DO UPDATE SET window_id=$1 WHERE vinyl_api_budgets.window_id <= $1-1100 RETURNING bucket",
      [Date.now()],
    );
    if (!slot.rows.length)
      throw new ApiError("Artwork lookup is busy. Try again shortly.", 429);
    const quote = (s: string) =>
      '"' + s.replace(/[\\"!+\-~^:?*(){}\[\]&|]/g, " ") + '"';
    const url = new URL("https://musicbrainz.org/ws/2/release-group/");
    url.searchParams.set(
      "query",
      `releasegroup:${quote(title)} AND artist:${quote(artist)}${kind ? ` AND primarytype:${kind.toLowerCase()}` : ""}`,
    );
    url.searchParams.set("fmt", "json");
    url.searchParams.set("limit", "10");
    const response = await fetch(url, {
      headers: { "User-Agent": agent, Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new ApiError("Artwork lookup is unavailable.", 503);
    const value = await response.json(),
      mbid = exactReleaseGroup(
        value["release-groups"] || [],
        artist,
        title,
        kind,
      );
    let artwork = null;
    if (mbid) {
      const cover = await fetch(
        `https://coverartarchive.org/release-group/${mbid}/`,
        {
          headers: { "User-Agent": agent, Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
        },
      );
      if (cover.ok)
        artwork = approvedArtwork((await cover.json()).images, mbid);
      else if (cover.status !== 404)
        throw new ApiError("Artwork lookup is unavailable.", 503);
    }
    await db.query(
      "INSERT INTO vinyl_artwork_cache(key,data) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET data=$2,checked_at=now()",
      [key, artwork],
    );
    return json({ artwork, cached: false });
  } catch (e) {
    return apiError(e);
  }
}
