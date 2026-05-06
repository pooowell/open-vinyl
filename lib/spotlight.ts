import { albumId } from "@/lib/album";
import type { AlbumDetails, StoredAlbum } from "@/lib/types";

const legacyHiddenTags = new Set([
  "current Discogs want-list signal",
  "all-time Discogs collection signal"
]);

export function nextSpotlightIndex(albums: StoredAlbum[], currentId?: string): number {
  if (albums.length === 0) return -1;
  if (!currentId) return 0;

  const currentIndex = albums.findIndex((album) => album.id === currentId);
  if (currentIndex < 0) return 0;
  return (currentIndex + 1) % albums.length;
}

export function previousSpotlightIndex(albums: StoredAlbum[], currentId?: string): number {
  if (albums.length === 0) return -1;
  if (!currentId) return -1;

  const currentIndex = albums.findIndex((album) => album.id === currentId);
  if (currentIndex <= 0) return -1;
  return currentIndex - 1;
}

export function shouldShowTracklistGhost(isLoading: boolean, trackCount: number): boolean {
  return isLoading && trackCount === 0;
}

export function albumDetailLine(
  details: Pick<AlbumDetails, "country" | "genres" | "styles">
): string {
  return [details.country, ...details.genres, ...details.styles.slice(0, 3)]
    .filter(Boolean)
    .join(" · ");
}

export function visibleAlbumTags(album: StoredAlbum): string[] {
  const statusTag =
    album.status === "want" ? "Wishlist" : album.status === "owned" ? "Already own" : "";
  const sourceTag =
    album.source === "trending"
      ? "Trending"
      : album.source === "classic"
        ? "Top 100"
        : album.source === "import"
          ? "Personalized"
          : "";

  return Array.from(
    new Set(
      [statusTag, sourceTag, ...album.reasons]
        .filter(Boolean)
        .filter((tag) => !legacyHiddenTags.has(tag))
    )
  ).slice(0, 3);
}

export function applyLocalAlbumState(
  album: StoredAlbum,
  albums: Record<string, StoredAlbum>
): StoredAlbum | undefined {
  const local = albums[album.id] ?? albums[albumId(album.artist, album.title)];
  if (!local) return album;

  const merged = {
    ...album,
    ...local,
    image: local.image ?? album.image,
    year: local.year ?? album.year,
    discogsUrl: local.discogsUrl ?? album.discogsUrl,
    discogsReleaseId: local.discogsReleaseId ?? album.discogsReleaseId,
    source: album.source,
    score: Math.max(album.score, local.score),
    reasons: Array.from(new Set([...album.reasons, ...local.reasons]))
  };

  if (merged.status === "owned" || merged.status === "dismissed" || merged.status === "want") {
    return undefined;
  }
  return merged;
}
