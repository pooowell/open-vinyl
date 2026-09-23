import { describe, expect, it } from "vitest";
import {
  discoveryQueries,
  rankDiscovery,
  type DiscoveryCandidate,
} from "@/lib/discovery";
import { catalogSchema, newLibraryRecord } from "@/lib/library";
function pick(
  id: number,
  artist: string,
  title = `Album ${id}`,
  options: Partial<DiscoveryCandidate> = {},
): DiscoveryCandidate {
  return {
    catalog: catalogSchema.parse({
      id: `master:${id}`,
      masterId: id,
      artist,
      title,
      genres: ["Rock"],
      styles: ["Indie Rock"],
      formats: ["Vinyl", "Album"],
      source: "discogs",
    }),
    have: 100,
    want: 20,
    popular: false,
    ...options,
  };
}
function saved(
  candidate: DiscoveryCandidate,
  state: "owned" | "wanted" | "dismissed" = "owned",
) {
  return { ...newLibraryRecord(candidate.catalog), [state]: true };
}
describe("collection recommendations", () => {
  it("profiles records beyond the first 20 and rotates bounded query sources", () => {
    const library = Array.from({ length: 50 }, (_, i) =>
      saved(pick(i + 1, i < 20 ? `Old artist ${i}` : "Newest artist")),
    );
    library.slice(20).forEach((r) => {
      r.catalog.styles = ["Soul"];
    });
    const queries = discoveryQueries(library);
    expect(queries).toHaveLength(6);
    expect(queries).toContainEqual({
      type: "release",
      sort: "have",
      page: 1,
      popular: true,
    });
    expect(queries).toContainEqual({
      type: "master",
      sort: "have",
      page: 1,
      popular: true,
    });
    expect(queries.find((q) => q.style)?.style).toBe("Soul");
    expect(queries.find((q) => q.artist)?.artist).toBe("Newest artist");
    expect(discoveryQueries(library, 2).filter((q) => q.artist)).not.toEqual(
      queries.filter((q) => q.artist),
    );
  });
  it("excludes owned, wishlisted and hidden albums across masters and normalized titles", () => {
    const library = [
      saved(pick(1, "The Radiohead", "In Rainbows")),
      saved(pick(2, "Radiohead", "Kid A"), "wanted"),
      saved(pick(3, "Radiohead", "The Bends"), "dismissed"),
    ];
    const result = rankDiscovery(
      [
        pick(1, "Radiohead", "In Rainbows"),
        pick(8, "Radiohead", "In Rainbows"),
        pick(9, "Radiohead", "Kid A"),
        pick(3, "Radiohead", "The Bends"),
        pick(4, "Radiohead", "OK Computer"),
      ],
      library,
    );
    expect(result.records.map((r) => r.title)).toEqual(["OK Computer"]);
  });
  it("balances all three sources, prioritizes shared styles, caps artists and emits no narrative", () => {
    const library = [saved(pick(1, "Owned artist"))];
    const candidates = [
      pick(2, "New artist"),
      pick(3, "Owned artist"),
      pick(4, "Popular artist", undefined, {
        popular: true,
        popularRank: 0,
        have: 100000,
      }),
      pick(5, "Owned artist"),
      pick(6, "Owned artist"),
      pick(7, "New artist"),
      pick(8, "Unrelated"),
    ];
    candidates[2].catalog.styles = [];
    candidates[2].catalog.genres = [];
    candidates[6].catalog.styles = [];
    candidates[6].catalog.genres = [];
    const result = rankDiscovery(candidates, library);
    expect(result.records.slice(0, 3).map((r) => r.id)).toEqual([
      "master:2",
      "master:3",
      "master:4",
    ]);
    expect(result.groups.popular).toEqual(["master:4"]);
    expect(
      result.records.filter((r) => r.artist === "Owned artist"),
    ).toHaveLength(2);
    expect(
      result.records.filter((r) => r.artist === "New artist"),
    ).toHaveLength(1);
    expect(result.records.every((r) => !r.reasons.length)).toBe(true);
  });
  it("deduplicates both masters and artist/title and filters non-album, unofficial and compilation hits", () => {
    const candidates = [
      pick(1, "A", "Album", { popular: true }),
      pick(1, "A", "Album", { popular: true }),
      pick(2, "A", "Album", { popular: true }),
      ...Array.from({ length: 4 }, (_, i) =>
        pick(i + 3, `Artist ${i}`, undefined, { popular: true }),
      ),
    ];
    candidates[3].catalog.formats = ["Vinyl", "Single"];
    candidates[4].catalog.formats.push("Unofficial Release");
    candidates[5].catalog.formats.push("Compilation");
    candidates[6].catalog.formats.push("Box Set");
    expect(rankDiscovery(candidates, []).records.map((r) => r.title)).toEqual([
      "Album",
    ]);
  });
  it("merges popular eligibility across duplicated sources and uses source rank for cold start", () => {
    const candidates = [
      pick(1, "A", undefined, { popular: true, popularRank: 1, have: 50000 }),
      pick(2, "B", undefined, { popular: true, popularRank: 0, have: 500 }),
      pick(2, "B", undefined, { have: 500000 }),
    ];
    const result = rankDiscovery(candidates, []);
    expect(result.records.map((r) => r.id)).toEqual(["master:2", "master:1"]);
    expect(result.personalized).toBe(false);
    expect(discoveryQueries([])).toHaveLength(2);
  });
});
