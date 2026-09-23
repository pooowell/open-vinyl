import type { Artwork, ArtworkKind } from "@/lib/artwork";
import { apiRequest, RequestError } from "@/lib/library-client";

type Lookup = { promise: Promise<Artwork | null>; expiresAt: number };
const lookups = new Map<string, Lookup>();
let queue: Promise<unknown> = Promise.resolve();
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function lookupArtwork(
  artist: string,
  title: string,
  kind?: ArtworkKind,
) {
  const key = `${artist.trim().toLowerCase()}\n${title.trim().toLowerCase()}\n${kind || ""}`;
  const prior = lookups.get(key);
  if (prior && prior.expiresAt > Date.now()) return prior.promise;

  const entry: Lookup = { promise: Promise.resolve(null), expiresAt: Infinity };
  entry.promise = queue.then(async () => {
    let cached = false;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const result = await apiRequest<{
            artwork: Artwork | null;
            cached: boolean;
          }>(
            "/api/artwork",
            { artist, title, kind },
            "POST",
            AbortSignal.timeout(20000),
          );
          cached = result.cached;
          entry.expiresAt = Date.now() + 5 * 60 * 60 * 1000;
          return result.artwork;
        } catch (error) {
          if (
            !(error instanceof RequestError) ||
            error.status !== 429 ||
            attempt === 2
          ) {
            // A temporary outage must not become a cached "no artwork" result.
            entry.expiresAt = Date.now() + 60000;
            return null;
          }
          await pause(1600);
        }
      }
      return null;
    } finally {
      // Cached lookups do not hit MusicBrainz and can proceed immediately.
      if (!cached) await pause(1100);
    }
  });
  queue = entry.promise.catch(() => null);
  lookups.set(key, entry);
  for (const [oldKey, oldEntry] of lookups) {
    if (lookups.size <= 200) break;
    if (oldEntry.expiresAt !== Infinity) lookups.delete(oldKey);
  }
  return entry.promise;
}
