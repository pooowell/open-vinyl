import { afterEach, beforeEach, expect, it, vi } from "vitest";

const artwork = {
  image: "https://coverartarchive.org/release/example/front-500.jpg",
  sourceUrl: "https://musicbrainz.org/release-group/example",
  credit: "Cover Art Archive",
};
const reply = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status });
let fetchMock: ReturnType<typeof vi.fn>;
let browserStorage: Map<string, string>;
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  browserStorage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => browserStorage.get(key) ?? null,
    setItem: (key: string, value: string) => browserStorage.set(key, value),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("shares matching album lookups and reuses the cached artwork", async () => {
  fetchMock.mockResolvedValue(reply({ artwork, cached: true }));
  const { lookupArtwork } = await import("@/lib/artwork-client");
  const first = lookupArtwork("Sade", "Love Deluxe");
  expect(lookupArtwork(" sade ", "love deluxe")).toBe(first);
  expect(await first).toEqual(artwork);
  expect(await lookupArtwork("Sade", "Love Deluxe")).toEqual(artwork);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("loads server-cached albums without adding a delay between covers", async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(reply({ artwork, cached: true })),
  );
  const { lookupArtwork } = await import("@/lib/artwork-client");
  const start = Date.now();
  await Promise.all([
    lookupArtwork("Sade", "Love Deluxe"),
    lookupArtwork("Sade", "Diamond Life"),
  ]);
  expect(Date.now()).toBe(start);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("does not reuse album artwork for a single with the same artist and title", async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(reply({ artwork, cached: true })),
  );
  const { lookupArtwork } = await import("@/lib/artwork-client");
  await lookupArtwork("Gorillaz", "Demon Days", "Album");
  await lookupArtwork("Gorillaz", "Demon Days", "Single");
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).kind).toBe("Album");
  expect(JSON.parse(fetchMock.mock.calls[1][1].body).kind).toBe("Single");
});

it("paces uncached requests and remembers confirmed missing artwork", async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(reply({ artwork: null, cached: false })),
  );
  const { lookupArtwork } = await import("@/lib/artwork-client");
  const first = lookupArtwork("Sade", "Love Deluxe");
  const second = lookupArtwork("Sade", "Diamond Life");
  await vi.advanceTimersByTimeAsync(1099);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1100);
  expect(await first).toBeNull();
  expect(await second).toBeNull();
  expect(await lookupArtwork("Sade", "Love Deluxe")).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("retries a temporary outage on a later visit instead of caching it for five hours", async () => {
  fetchMock
    .mockResolvedValueOnce(reply({ error: "Unavailable" }, 503))
    .mockResolvedValueOnce(reply({ artwork, cached: true }));
  const { lookupArtwork } = await import("@/lib/artwork-client");
  const first = lookupArtwork("Sade", "Love Deluxe");
  await vi.advanceTimersByTimeAsync(1100);
  expect(await first).toBeNull();
  await vi.advanceTimersByTimeAsync(60000);
  expect(await lookupArtwork("Sade", "Love Deluxe")).toEqual(artwork);
});

it("backs off when the shared MusicBrainz slot is busy", async () => {
  fetchMock
    .mockResolvedValueOnce(reply({ error: "Busy" }, 429))
    .mockResolvedValueOnce(reply({ artwork, cached: false }));
  const { lookupArtwork } = await import("@/lib/artwork-client");
  const result = lookupArtwork("Sade", "Love Deluxe");
  await vi.advanceTimersByTimeAsync(1599);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1101);
  expect(await result).toEqual(artwork);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("locks a slow cover to its fallback and keeps late artwork for a later visit", async () => {
  let complete!: (response: Response) => void;
  fetchMock.mockImplementation(
    () =>
      new Promise<Response>((resolve) => {
        complete = resolve;
      }),
  );
  const { resolveArtwork } = await import("@/lib/artwork-client");
  const firstView = resolveArtwork("Sade", "Love Deluxe", "Album");
  await vi.advanceTimersByTimeAsync(1500);
  expect(await firstView).toBeNull();
  complete(reply({ artwork, cached: true }));
  await vi.advanceTimersByTimeAsync(0);
  expect(await firstView).toBeNull();
  expect(await resolveArtwork("Sade", "Love Deluxe", "Album")).toEqual(artwork);
});

it("reuses saved Archive artwork after a reload, without a new lookup", async () => {
  fetchMock.mockResolvedValueOnce(reply({ artwork, cached: true }));
  const firstPage = await import("@/lib/artwork-client");
  expect(await firstPage.resolveArtwork("Sade", "Love Deluxe")).toEqual(
    artwork,
  );
  vi.resetModules();
  const secondPage = await import("@/lib/artwork-client");
  expect(await secondPage.resolveArtwork("Sade", "Love Deluxe")).toEqual(
    artwork,
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("recovers from expired or malformed browser artwork storage", async () => {
  fetchMock.mockImplementation(() =>
    Promise.resolve(reply({ artwork, cached: true })),
  );
  const firstPage = await import("@/lib/artwork-client");
  await firstPage.resolveArtwork("Sade", "Love Deluxe");
  await vi.advanceTimersByTimeAsync(5 * 60 * 60 * 1000 + 1);
  vi.resetModules();
  await (
    await import("@/lib/artwork-client")
  ).resolveArtwork("Sade", "Love Deluxe");
  expect(fetchMock).toHaveBeenCalledTimes(2);
  browserStorage.set("vinyl-artwork-v1", "invalid JSON");
  vi.resetModules();
  await (
    await import("@/lib/artwork-client")
  ).resolveArtwork("Sade", "Love Deluxe");
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
