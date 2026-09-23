import { expect, it } from "vitest";
import { artworkKind, exactReleaseGroup, approvedArtwork } from "@/lib/artwork";
import { searchEquipment } from "@/lib/equipment";
const id = "12345678-1234-1234-1234-123456789012";
const group = { id, title: "Love Deluxe", "artist-credit": [{ name: "Sade" }] };
it("matches one exact album/artist, never a fuzzy or ambiguous cover", () => {
  expect(exactReleaseGroup([group], "Sade (2)", "Love Deluxe")).toBe(id);
  expect(exactReleaseGroup([group], "Someone else", "Love Deluxe")).toBe(null);
  expect(exactReleaseGroup([group], "Sade", "Love Deluxe Remixes")).toBe(null);
  expect(
    exactReleaseGroup(
      [group, { ...group, id: "22345678-1234-1234-1234-123456789012" }],
      "Sade",
      "Love Deluxe",
    ),
  ).toBe(null);
});
it("uses only approved front artwork from trusted HTTPS archive hosts", () => {
  const cover = {
    front: true,
    approved: true,
    thumbnails: { "500": "https://archive.org/download/cover/image.jpg" },
  };
  expect(approvedArtwork([cover], id)?.credit).toBe("Cover Art Archive");
  expect(approvedArtwork([{ ...cover, front: false }], id)).toBe(null);
  expect(approvedArtwork([{ ...cover, approved: false }], id)).toBe(null);
  for (const url of [
    "http://untrusted.test/cover.jpg",
    "ftp://archive.org/cover.jpg",
    "https://archive.org.evil.test/image.jpg",
    "javascript:alert(1)",
  ])
    expect(
      approvedArtwork([{ ...cover, thumbnails: { "500": url } }], id),
    ).toBe(null);
});

it("upgrades legacy Archive thumbnails to HTTPS", () => {
  expect(
    approvedArtwork(
      [
        {
          front: true,
          approved: true,
          thumbnails: {
            large: "http://coverartarchive.org/release/example/cover-500.jpg",
          },
        },
      ],
      id,
    )?.image,
  ).toBe("https://coverartarchive.org/release/example/cover-500.jpg");
});
it("searches equipment by model and category", () => {
  expect(searchEquipment("turntable", "lp120")[0].model).toBe(
    "Audio-Technica AT-LP120XUSB",
  );
  expect(searchEquipment("speakers", "yu6")[0].model).toBe("Kanto YU6");
  expect(searchEquipment("speakers", "lp120")).toEqual([]);
  expect(searchEquipment("turntable", "unknown custom model")).toEqual([]);
});

it("accepts current Cover Art Archive thumbnail endpoints", () => {
  expect(
    approvedArtwork(
      [
        {
          front: true,
          approved: true,
          thumbnails: {
            "500": "https://coverartarchive.org/release/123/cover-500.jpg",
          },
        },
      ],
      id,
    )?.image,
  ).toContain("coverartarchive.org");
});

it("distinguishes an album from a same-named single using the record format", () => {
  const album = { ...group, "primary-type": "Album" };
  const single = {
    ...group,
    id: "22345678-1234-1234-1234-123456789012",
    "primary-type": "Single",
  };
  expect(artworkKind(["Vinyl", "LP", "Reissue"])).toBe("Album");
  expect(artworkKind(["Vinyl", '12"', "EP"])).toBe("EP");
  expect(artworkKind(["Vinyl", '7"', "Single"])).toBe("Single");
  expect(artworkKind(["Vinyl"])).toBeUndefined();
  expect(
    exactReleaseGroup([single, album], "Sade", "Love Deluxe", "Album"),
  ).toBe(id);
  expect(
    exactReleaseGroup([single, album], "Sade", "Love Deluxe", "Single"),
  ).toBe(single.id);
  expect(exactReleaseGroup([single, album], "Sade", "Love Deluxe")).toBeNull();
  expect(
    exactReleaseGroup([single], "Sade", "Love Deluxe", "Album"),
  ).toBeNull();
  expect(
    exactReleaseGroup(
      [album, { ...album, id: single.id }],
      "Sade",
      "Love Deluxe",
      "Album",
    ),
  ).toBeNull();
});
