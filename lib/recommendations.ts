import { albumId, normalizeText, primaryArtist } from "@/lib/album";
import type { NormalizedTrack, StoredAlbum } from "@/lib/types";

interface AlbumAccumulator {
  artist: string;
  title: string;
  tracks: Set<string>;
  rows: number;
  playlists: Set<string>;
  sources: Set<string>;
  msPlayed: number;
}

export function buildAlbumCandidates(
  tracks: NormalizedTrack[],
  existingAlbums: Record<string, StoredAlbum>
): StoredAlbum[] {
  const groups = new Map<string, AlbumAccumulator>();

  for (const track of tracks) {
    if (!track.album?.trim()) continue;

    const artist = track.albumArtist || primaryArtist(track.artists);
    const title = track.album.trim();
    const id = albumId(artist, title);
    const current =
      groups.get(id) ??
      {
        artist,
        title,
        tracks: new Set<string>(),
        rows: 0,
        playlists: new Set<string>(),
        sources: new Set<string>(),
        msPlayed: 0
      };

    current.rows += 1;
    current.tracks.add(normalizeText(track.title));
    current.sources.add(track.source);
    if (track.playlistName) current.playlists.add(track.playlistName);
    if (track.msPlayed) current.msPlayed += track.msPlayed;
    groups.set(id, current);
  }

  return Array.from(groups.entries())
    .map(([id, group]) => {
      const score =
        group.tracks.size * 10 +
        group.rows * 3 +
        group.playlists.size * 7 +
        Math.min(30, Math.round(group.msPlayed / 60000)) +
        (group.sources.has("spotify_library") ? 12 : 0) +
        (group.sources.has("streaming_history") ? 6 : 0);
      const reasons = [
        `${group.tracks.size} imported ${group.tracks.size === 1 ? "track" : "tracks"}`,
        group.playlists.size > 0 ? `${group.playlists.size} playlist ${group.playlists.size === 1 ? "match" : "matches"}` : "",
        group.msPlayed > 0 ? `${Math.round(group.msPlayed / 60000)} listening minutes` : "",
        existingAlbums[id]?.status === "want" ? "already on wishlist" : ""
      ].filter(Boolean);

      return {
        id,
        artist: group.artist,
        title: group.title,
        source: "import" as const,
        score,
        reasons,
        status: existingAlbums[id]?.status,
        trackCount: group.tracks.size,
        lastUpdated: Date.now()
      };
    })
    .sort((a, b) => b.score - a.score || a.artist.localeCompare(b.artist));
}

export function rankRecommendations(
  candidates: StoredAlbum[],
  existingAlbums: Record<string, StoredAlbum>
): StoredAlbum[] {
  return candidates
    .map((candidate) => ({
      ...candidate,
      ...pickEnrichment(candidate, existingAlbums[candidate.id]),
      status: existingAlbums[candidate.id]?.status ?? candidate.status
    }))
    .filter((candidate) => candidate.status !== "owned")
    .filter((candidate) => candidate.status !== "dismissed")
    .sort((a, b) => {
      if (a.status === "want" && b.status !== "want") return -1;
      if (b.status === "want" && a.status !== "want") return 1;
      return b.score - a.score;
    });
}

export function listByStatus(
  albums: Record<string, StoredAlbum>,
  status: "owned" | "want" | "dismissed"
): StoredAlbum[] {
  return Object.values(albums)
    .filter((album) => album.status === status)
    .sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
}

export function mergeAlbumLists(
  albums: Record<string, StoredAlbum>,
  incoming: StoredAlbum[]
): Record<string, StoredAlbum> {
  const next = { ...albums };
  for (const album of incoming) {
    const existing = next[album.id];
    next[album.id] = {
      ...existing,
      ...album,
      score: Math.max(existing?.score ?? 0, album.score),
      status: existing?.status ?? album.status,
      reasons: Array.from(new Set([...(existing?.reasons ?? []), ...album.reasons])),
      lastUpdated: Date.now()
    };
  }
  return next;
}

function pickEnrichment(candidate: StoredAlbum, existing?: StoredAlbum) {
  return {
    image: existing?.image ?? candidate.image,
    year: existing?.year ?? candidate.year,
    discogsUrl: existing?.discogsUrl ?? candidate.discogsUrl,
    discogsReleaseId: existing?.discogsReleaseId ?? candidate.discogsReleaseId
  };
}
