import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown) => fn }));
vi.mock("@/lib/db", () => ({
  databaseConfigured: () => false,
  getDb: vi.fn(),
}));
import { catalogValuation } from "@/lib/catalog";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function mockPrices(status: number, data: unknown) {
  vi.stubEnv("DISCOGS_TOKEN", "test-token");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.includes("price_suggestions")
        ? Response.json(data, { status })
        : Response.json({
            lowest_price: { value: 12, currency: "USD" },
            num_for_sale: 4,
          }),
    ),
  );
}
describe("Discogs valuation responses", () => {
  it("returns a selected-condition suggestion separately from the asking-price floor", async () => {
    mockPrices(200, {
      "Near Mint (NM or M-)": { value: 29, currency: "EUR" },
      "Mint (M)": { value: 40, currency: "EUR" },
    });
    expect(await catalogValuation(1, "NM", false)).toMatchObject({
      state: "available",
      estimate: { value: 29, currency: "EUR" },
      asking: { value: 12, currency: "USD" },
      assumedMint: false,
    });
  });
  it("keeps an actionable seller-settings state without substituting listing prices", async () => {
    mockPrices(404, {
      message: "You must fill out your seller settings first.",
    });
    const result = await catalogValuation(1, "VG+", false);
    expect(result).toMatchObject({
      state: "seller_setup_required",
      asking: { value: 12, currency: "USD" },
    });
    expect(result.estimate).toBeUndefined();
  });
  it("handles unavailable and empty suggestions without inventing a value", async () => {
    mockPrices(200, {});
    expect(await catalogValuation(1, "M", false)).toMatchObject({
      state: "no_sales",
      estimate: undefined,
    });
    mockPrices(503, { message: "Unavailable" });
    expect(await catalogValuation(1, "M", false)).toMatchObject({
      state: "unavailable",
    });
  });
  it("does not spend a catalog request when the record is ungraded", async () => {
    mockPrices(200, {});
    expect(await catalogValuation(1, "", false)).toMatchObject({
      state: "ungraded",
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});
