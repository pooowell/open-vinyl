import { expect, it, vi, afterEach } from "vitest";
vi.mock("@/lib/library-client", () => ({
  loadRecords: vi.fn(),
  saveRecord: vi.fn(),
}));
import { loadRecords, saveRecord } from "@/lib/library-client";
import { catalogSchema, newLibraryRecord } from "@/lib/library";
import {
  completePendingAdd,
  parsePendingAdd,
  rememberPendingAdd,
} from "@/lib/pending-add";
const catalog = catalogSchema.parse({
  id: "master:10",
  masterId: 10,
  artist: "Sade",
  title: "Love Deluxe",
  source: "discogs",
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it("expires invalid and old intents", () => {
  expect(parsePendingAdd("invalid")).toBe(null);
  expect(
    parsePendingAdd(
      JSON.stringify({ catalog, action: "owned", createdAt: 0 }),
      31 * 60000,
    ),
  ).toBe(null);
  expect(
    parsePendingAdd(
      JSON.stringify({ catalog, action: "delete", createdAt: 1 }),
      2,
    ),
  ).toBe(null);
});
it("carries a wishlist choice through authentication without toggling existing saves off", async () => {
  const values = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    setItem: (k: string, v: string) => values.set(k, v),
    getItem: (k: string) => values.get(k) || null,
    removeItem: (k: string) => values.delete(k),
  });
  vi.mocked(loadRecords).mockResolvedValue([]);
  vi.mocked(saveRecord).mockImplementation(async (_, r) => ({
    ...r,
    version: 1,
  }));
  rememberPendingAdd(catalog, "wanted");
  expect(await completePendingAdd()).toBe(true);
  expect(saveRecord).toHaveBeenCalledWith(
    "cloud",
    expect.objectContaining({ wanted: true, owned: false, catalog }),
  );
  expect(values.size).toBe(0);
  vi.mocked(saveRecord).mockClear();
  vi.mocked(loadRecords).mockResolvedValue([
    { ...newLibraryRecord(catalog), wanted: true },
  ]);
  rememberPendingAdd(catalog, "wanted");
  await completePendingAdd();
  expect(saveRecord).not.toHaveBeenCalled();
});
it("keeps pending album on a failed save so it can be retried", async () => {
  const values = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    setItem: (k: string, v: string) => values.set(k, v),
    getItem: (k: string) => values.get(k) || null,
    removeItem: (k: string) => values.delete(k),
  });
  vi.mocked(loadRecords).mockResolvedValue([]);
  vi.mocked(saveRecord).mockRejectedValue(new Error("offline"));
  rememberPendingAdd(catalog, "owned");
  await expect(completePendingAdd()).rejects.toThrow("offline");
  expect(values.size).toBe(1);
});
