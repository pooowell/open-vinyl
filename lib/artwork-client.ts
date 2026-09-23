import type { Artwork, ArtworkKind } from "@/lib/artwork";
import { apiRequest, RequestError } from "@/lib/library-client";

type Lookup = { promise: Promise<Artwork | null>; expiresAt: number };
const lookups = new Map<string, Lookup>();
let queue: Promise<unknown> = Promise.resolve();
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const storageKey = "vinyl-artwork-v1";
type SavedArtwork = { artwork: Artwork; expiresAt: number };
function savedArtwork(): Record<string, SavedArtwork> {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || "{}");
    return value && typeof value === "object" && !Array.isArray(value)
      ? value
      : {};
  } catch {
    return {};
  }
}
function readSaved(key: string): Artwork | null {
  const entry = savedArtwork()[key];
  try {
    const image = new URL(entry.artwork.image);
    return entry.expiresAt > Date.now() &&
      image.protocol === "https:" &&
      (image.hostname === "coverartarchive.org" ||
        image.hostname === "archive.org" ||
        image.hostname.endsWith(".archive.org"))
      ? entry.artwork
      : null;
  } catch {
    return null;
  }
}
function remember(key: string, artwork: Artwork) {
  try {
    const entries = Object.entries(savedArtwork())
      .filter(
        ([oldKey, value]) => oldKey !== key && value?.expiresAt > Date.now(),
      )
      .slice(-199);
    entries.push([
      key,
      { artwork, expiresAt: Date.now() + 5 * 60 * 60 * 1000 },
    ]);
    localStorage.setItem(
      storageKey,
      JSON.stringify(Object.fromEntries(entries)),
    );
  } catch {
    /* Browser storage may be unavailable. In-memory caching still works. */
  }
}

// Pick one source before rendering. A late lookup is cached for the next visit,
// never swapped into a cover the reader is already looking at.
export function resolveArtwork(
  artist: string,
  title: string,
  kind?: ArtworkKind,
) {
  return new Promise<Artwork | null>((resolve) => {
    const timeout = setTimeout(() => resolve(null), 1500);
    void lookupArtwork(artist, title, kind).then((artwork) => {
      clearTimeout(timeout);
      resolve(artwork);
    });
  });
}

export function lookupArtwork(
  artist: string,
  title: string,
  kind?: ArtworkKind,
) {
  const key = `${artist.trim().toLowerCase()}\n${title.trim().toLowerCase()}\n${kind || ""}`;
  const prior = lookups.get(key);
  if (prior && prior.expiresAt > Date.now()) return prior.promise;

  const stored = readSaved(key);
  if (stored) return Promise.resolve(stored);

  let cached = false;
  const entry: Lookup = { promise: Promise.resolve(null), expiresAt: Infinity };
  entry.promise = queue.then(async () => {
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
        if (result.artwork) remember(key, result.artwork);
        return result.artwork;
      } catch (error) {
        if (
          !(error instanceof RequestError) ||
          error.status !== 429 ||
          attempt === 2
        ) {
          entry.expiresAt = Date.now() + 60000;
          return null;
        }
        await pause(1600);
      }
    }
    return null;
  });
  // Pace the next upstream request without delaying an already resolved cover.
  queue = entry.promise.then(() => (cached ? undefined : pause(1100)));
  lookups.set(key, entry);
  for (const [oldKey, oldEntry] of lookups) {
    if (lookups.size <= 200) break;
    if (oldEntry.expiresAt !== Infinity) lookups.delete(oldKey);
  }
  return entry.promise;
}
