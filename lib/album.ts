import type { StoredAlbum } from "@/lib/types";

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " ")
    .replace(/['".,!?()[\]{}:;]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function albumId(artist: string, title: string): string {
  return `${normalizeText(artist).replace(/\s+/g, "-")}::${normalizeText(title).replace(/\s+/g, "-")}`;
}

export function splitArtists(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(/\s*(?:,|;|\||\/|&|\band\b)\s*/i)
    .map((artist) => artist.trim())
    .filter(Boolean);
}

export function primaryArtist(artists: string[], fallback = "Unknown Artist"): string {
  return artists.find(Boolean) || fallback;
}

export function upsertAlbum(
  albums: Record<string, StoredAlbum>,
  incoming: StoredAlbum
): Record<string, StoredAlbum> {
  const existing = albums[incoming.id];
  return {
    ...albums,
    [incoming.id]: {
      ...existing,
      ...incoming,
      status: existing?.status ?? incoming.status,
      reasons: Array.from(new Set([...(existing?.reasons ?? []), ...incoming.reasons])),
      score: Math.max(existing?.score ?? 0, incoming.score),
      lastUpdated: Date.now()
    }
  };
}
