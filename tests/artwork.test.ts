import { expect, it } from "vitest";
import { exactReleaseGroup, approvedArtwork } from "@/lib/artwork";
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
    "http://archive.org/cover.jpg",
    "https://archive.org.evil.test/image.jpg",
    "javascript:alert(1)",
  ])
    expect(
      approvedArtwork([{ ...cover, thumbnails: { "500": url } }], id),
    ).toBe(null);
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
