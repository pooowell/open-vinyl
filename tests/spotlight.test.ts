import { describe, expect, it } from "vitest";
import {
  applyLocalAlbumState,
  albumDetailLine,
  nextSpotlightIndex,
  previousSpotlightIndex,
  shouldShowTracklistGhost,
  visibleAlbumTags
} from "@/lib/spotlight";
import type { StoredAlbum } from "@/lib/types";

const albums: StoredAlbum[] = [
  {
    id: "one",
    artist: "Artist One",
    title: "One",
    source: "trending",
    score: 1,
    reasons: ["Trending"]
  },
  {
    id: "two",
    artist: "Artist Two",
    title: "Two",
    source: "classic",
    score: 1,
    reasons: ["Top 100"]
  },
  {
    id: "three",
    artist: "Artist Three",
    title: "Three",
    source: "import",
    score: 1,
    reasons: ["Personalized"]
  }
];

describe("spotlight helpers", () => {
  it("advances to the next album after acting on the current album", () => {
    expect(nextSpotlightIndex(albums, "one")).toBe(1);
    expect(nextSpotlightIndex(albums, "two")).toBe(2);
  });

  it("wraps back to the first album at the end of the feed", () => {
    expect(nextSpotlightIndex(albums, "three")).toBe(0);
  });

  it("moves to the previous album without wrapping at the start of the feed", () => {
    expect(previousSpotlightIndex(albums, "two")).toBe(0);
    expect(previousSpotlightIndex(albums, "one")).toBe(-1);
  });

  it("starts at the first album when no current id exists", () => {
    expect(nextSpotlightIndex(albums)).toBe(0);
  });

  it("removes legacy verbose Discogs signal tags", () => {
    expect(
      visibleAlbumTags({
        ...albums[0],
        status: "want",
        reasons: ["current Discogs want-list signal", "Trending"]
      })
    ).toEqual(["Wishlist", "Trending"]);
  });

  it("hides locally dismissed or owned albums from discover feeds", () => {
    expect(
      applyLocalAlbumState(albums[0], {
        [albums[0].id]: {
          ...albums[0],
          status: "dismissed"
        }
      })
    ).toBeUndefined();

    expect(
      applyLocalAlbumState(albums[1], {
        [albums[1].id]: {
          ...albums[1],
          status: "owned"
        }
      })
    ).toBeUndefined();
  });

  it("hides locally wishlisted albums from discover feeds", () => {
    expect(
      applyLocalAlbumState(albums[0], {
        [albums[0].id]: {
          ...albums[0],
          status: "want",
          reasons: ["Saved locally"]
        }
      })
    ).toBeUndefined();
  });

  it("shows a tracklist ghost only while details are loading without tracks", () => {
    expect(shouldShowTracklistGhost(true, 0)).toBe(true);
    expect(shouldShowTracklistGhost(true, 4)).toBe(false);
    expect(shouldShowTracklistGhost(false, 0)).toBe(false);
  });

  it("does not render a falsey detail line as zero", () => {
    expect(albumDetailLine({ genres: [], styles: [] })).toBe("");
    expect(
      albumDetailLine({
        country: "Europe",
        genres: ["Electronic"],
        styles: ["Disco", "House", "Electro", "French House"]
      })
    ).toBe("Europe · Electronic · Disco · House · Electro");
  });
});
