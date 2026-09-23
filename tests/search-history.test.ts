import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearSearchHistory,
  readSearchHistory,
  recentSearches,
  rememberSearch,
} from "@/lib/search-history";
afterEach(() => vi.unstubAllGlobals());
function storage() {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  return values;
}
describe("recent searches", () => {
  it("keeps eight trimmed unique queries, rejecting malformed data", () => {
    expect(
      recentSearches([
        null,
        3,
        " ",
        "Radiohead",
        "radiohead",
        " Currents ",
        "x".repeat(201),
      ]),
    ).toEqual(["Radiohead", "Currents"]);
    expect(
      recentSearches(Array.from({ length: 20 }, (_, i) => String(i))),
    ).toHaveLength(8);
    expect(recentSearches({ query: "bad" })).toEqual([]);
  });
  it("moves a repeated query to the top and clears only the current user history", () => {
    storage();
    rememberSearch("jhn", "Radiohead");
    rememberSearch("jhn", "Currents");
    rememberSearch("jhn", "radiohead");
    rememberSearch("other", "093624952176");
    expect(readSearchHistory("jhn")).toEqual(["radiohead", "Currents"]);
    clearSearchHistory("jhn");
    expect(readSearchHistory("jhn")).toEqual([]);
    expect(readSearchHistory("other")).toEqual(["093624952176"]);
  });
  it("recovers from corrupt or inaccessible browser storage", () => {
    const values = storage();
    values.set("vinyl-destination:recent-searches:jhn", "invalid-json");
    expect(readSearchHistory("jhn")).toEqual([]);
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw Error("disabled");
      },
      setItem: () => {
        throw Error("disabled");
      },
      removeItem: () => {
        throw Error("disabled");
      },
    });
    expect(rememberSearch("jhn", "Album")).toEqual(["Album"]);
    expect(() => clearSearchHistory("jhn")).not.toThrow();
  });
});
