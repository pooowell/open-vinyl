import { describe, expect, it } from "vitest";
import { amazonVinylSearchUrl, safeDiscogsUrl } from "@/lib/externalLinks";
import type { StoredAlbum } from "@/lib/types";

const album: StoredAlbum = {
  id: "daft-punk-random-access-memories",
  artist: "Daft Punk",
  title: "Random Access Memories",
  year: "2013",
  source: "trending",
  score: 60,
  reasons: ["Trending"]
};

describe("external link helpers", () => {
  it("builds an Amazon vinyl search URL with an optional affiliate tag", () => {
    expect(amazonVinylSearchUrl(album, "prolly-20")).toBe(
      "https://www.amazon.com/s?k=Daft+Punk+Random+Access+Memories+vinyl&tag=prolly-20"
    );
  });

  it("omits blank Amazon affiliate tags", () => {
    expect(amazonVinylSearchUrl(album, "")).toBe(
      "https://www.amazon.com/s?k=Daft+Punk+Random+Access+Memories+vinyl"
    );
  });

  it("normalizes Discogs links and rejects non-Discogs URLs", () => {
    expect(safeDiscogsUrl("/release/123-release-title")).toBe(
      "https://www.discogs.com/release/123-release-title"
    );
    expect(safeDiscogsUrl("https://www.discogs.com/release/123")).toBe(
      "https://www.discogs.com/release/123"
    );
    expect(safeDiscogsUrl("https://example.com/release/123")).toBeUndefined();
  });
});
