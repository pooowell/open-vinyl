import type { StoredAlbum } from "@/lib/types";

export function amazonVinylSearchUrl(album: Pick<StoredAlbum, "artist" | "title">, affiliateTag = ""): string {
  const params = new URLSearchParams({
    k: `${album.artist} ${album.title} vinyl`.trim()
  });
  const tag = affiliateTag.trim();
  if (tag) params.set("tag", tag);
  return `https://www.amazon.com/s?${params.toString()}`;
}

export function safeDiscogsUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const normalized = url.startsWith("/") ? `https://www.discogs.com${url}` : url;

  try {
    const parsed = new URL(normalized);
    if (parsed.hostname !== "www.discogs.com" && parsed.hostname !== "discogs.com") {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}
