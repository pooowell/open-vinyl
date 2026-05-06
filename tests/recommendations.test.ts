import { describe, expect, it } from "vitest";
import { buildAlbumCandidates, rankRecommendations } from "@/lib/recommendations";
import type { NormalizedTrack, StoredAlbum } from "@/lib/types";

const tracks: NormalizedTrack[] = [
  {
    title: "Disorder",
    artists: ["Joy Division"],
    album: "Unknown Pleasures",
    source: "streaming_history",
    msPlayed: 200000
  },
  {
    title: "Shadowplay",
    artists: ["Joy Division"],
    album: "Unknown Pleasures",
    source: "spotify_playlist",
    playlistName: "Post punk"
  },
  {
    title: "Age of Consent",
    artists: ["New Order"],
    album: "Power, Corruption & Lies",
    source: "spotify_playlist",
    playlistName: "Post punk"
  }
];

describe("recommendations", () => {
  it("scores albums from repeated imported listening signals", () => {
    const candidates = buildAlbumCandidates(tracks, {});

    expect(candidates[0]).toMatchObject({
      artist: "Joy Division",
      title: "Unknown Pleasures"
    });
    expect(candidates[0].score).toBeGreaterThan(candidates[1].score);
    expect(candidates[0].reasons).toContain("2 imported tracks");
  });

  it("excludes owned and dismissed albums while preserving wanted albums", () => {
    const existing: Record<string, StoredAlbum> = {
      "joy-division::unknown-pleasures": {
        id: "joy-division::unknown-pleasures",
        artist: "Joy Division",
        title: "Unknown Pleasures",
        score: 1,
        reasons: [],
        source: "import",
        status: "owned"
      },
      "new-order::power-corruption-lies": {
        id: "new-order::power-corruption-lies",
        artist: "New Order",
        title: "Power, Corruption & Lies",
        score: 1,
        reasons: [],
        source: "import",
        status: "want"
      }
    };

    const ranked = rankRecommendations(buildAlbumCandidates(tracks, existing), existing);

    expect(ranked).toHaveLength(1);
    expect(ranked[0]).toMatchObject({
      artist: "New Order",
      status: "want"
    });
  });
});
