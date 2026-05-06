import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getClassicVinyl,
  getTrendingVinyl,
  searchDiscogs,
  enrichAlbums
} from "@/lib/discogs";

describe("Discogs client", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubEnv("DISCOGS_TOKEN", "test-token");
  });

  it("searches Discogs with token auth and maps vinyl releases", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          results: [
            {
              id: 123,
              title: "New Order - Power, Corruption & Lies",
              year: "1983",
              cover_image: "https://img.example/cover.jpg",
              uri: "/release/123",
              format: ["Vinyl", "LP"]
            }
          ]
        })
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await searchDiscogs({ artist: "New Order", title: "Power, Corruption & Lies" });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("api.discogs.com/database/search"),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Discogs token=test-token"
        })
      })
    );
    expect(result[0]).toMatchObject({
      id: "discogs-123",
      artist: "New Order",
      title: "Power, Corruption & Lies",
      year: "1983",
      discogsUrl: "https://www.discogs.com/release/123"
    });
  });

  it("enriches album candidates with first Discogs match", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            results: [
              {
                id: 456,
                title: "Joy Division - Unknown Pleasures",
                uri: "/release/456",
                thumb: "https://img.example/thumb.jpg",
                year: "1979"
              }
            ]
          })
      })
    );

    const enriched = await enrichAlbums([
      {
        id: "joy-division::unknown-pleasures",
        artist: "Joy Division",
        title: "Unknown Pleasures"
      }
    ]);

    expect(enriched[0]).toMatchObject({
      id: "joy-division::unknown-pleasures",
      discogsUrl: "https://www.discogs.com/release/456",
      image: "https://img.example/thumb.jpg",
      year: "1979"
    });
  });

  it("returns fallback classics when no Discogs token is configured", async () => {
    vi.stubEnv("DISCOGS_TOKEN", "");

    const classics = await getClassicVinyl(4);

    expect(classics).toHaveLength(4);
    expect(classics[0].source).toBe("classic");
  });

  it("throws a clear rate-limit error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: () => Promise.resolve("too many requests")
      })
    );

    await expect(searchDiscogs({ query: "rate limited" })).rejects.toThrow("Discogs rate limit exceeded");
  });

  it("returns trending vinyl from Discogs popularity search", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            results: [
              {
                id: 789,
                title: "Talking Heads - Remain In Light",
                uri: "/release/789",
                year: "1980"
              }
            ]
          })
      });
    vi.stubGlobal("fetch", fetchMock);

    const trending = await (getTrendingVinyl as (limit: number, page: number) => ReturnType<typeof getTrendingVinyl>)(10, 3);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("page=3"),
      expect.any(Object)
    );
    expect(trending[0]).toMatchObject({
      source: "trending",
      artist: "Talking Heads",
      title: "Remain In Light"
    });
  });

  it("passes page through classic vinyl popularity search", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          results: [
            {
              id: 321,
              title: "Miles Davis - Kind Of Blue",
              uri: "/release/321",
              year: "1959"
            }
          ]
        })
    });
    vi.stubGlobal("fetch", fetchMock);

    await (getClassicVinyl as (limit: number, page: number) => ReturnType<typeof getClassicVinyl>)(12, 4);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("page=4"),
      expect.any(Object)
    );
  });

});
