import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown) => fn }));
vi.mock("@/lib/db", () => ({
  databaseConfigured: () => false,
  getDb: vi.fn(),
}));
import { catalogPressings, discoverCatalog } from "@/lib/catalog";
import { catalogSchema, newLibraryRecord } from "@/lib/library";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function hit(id: number, type = "master") {
  return {
    id,
    type,
    master_id: type === "master" ? id : 10,
    title: "Artist - Album",
    format: ["Vinyl", "Album"],
    community: { have: 100, want: 20 },
  };
}
describe("Discogs discovery API", () => {
  it("requests Most Collected vinyl releases and masters without fabricating a release identity", async () => {
    vi.stubEnv("DISCOGS_TOKEN", "test");
    const fetcher = vi.fn(async (url: string) =>
      Response.json({
        results: [url.includes("type=master") ? hit(10) : hit(100, "release")],
        pagination: { page: 1, pages: 1 },
      }),
    );
    vi.stubGlobal("fetch", fetcher);
    const result = await discoverCatalog([]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    for (const [url] of fetcher.mock.calls) {
      expect(url).toContain("format=Vinyl");
      expect(url).toContain("sort=have&sort_order=desc");
    }
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({ id: "master:10", masterId: 10 });
    expect(result.records[0].releaseId).toBeUndefined();
  });
  it("keeps successful sources when one fails and surfaces a complete outage", async () => {
    vi.stubEnv("DISCOGS_TOKEN", "test");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("type=release")
          ? Response.json({}, { status: 503 })
          : Response.json({ results: [hit(10)] }),
      ),
    );
    expect((await discoverCatalog([])).records).toHaveLength(1);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({}, { status: 503 })),
    );
    await expect(discoverCatalog([])).rejects.toThrow("Discogs couldn’t load");
  });
  it("resolves a master through vinyl versions and hydrates actual release IDs", async () => {
    vi.stubEnv("DISCOGS_TOKEN", "test");
    const fetcher = vi.fn(async (url: string) =>
      url.includes("/versions")
        ? Response.json({
            versions: [
              { id: 77, format: "LP, Album", country: "US", released: "2010" },
            ],
            pagination: { page: 2, pages: 3 },
          })
        : Response.json({
            id: 77,
            master_id: 10,
            title: "Album",
            artists: [{ name: "Artist" }],
            formats: [{ name: "Vinyl", descriptions: ["LP", "Album"] }],
          }),
    );
    vi.stubGlobal("fetch", fetcher);
    const catalog = catalogSchema.parse({
      id: "master:10",
      masterId: 10,
      artist: "Artist",
      title: "Album",
      source: "discogs",
    });
    const result = await catalogPressings(catalog, 2);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      "https://api.discogs.com/masters/10/versions?format=Vinyl&per_page=6&page=2",
      "https://api.discogs.com/releases/77",
    ]);
    expect(result.pressings[0].catalog.releaseId).toBe(77);
    expect(result.hasMore).toBe(true);
    expect(newLibraryRecord(catalog).catalog.releaseId).toBeUndefined();
  });
});
