import { describe, expect, it } from "vitest";
import { nextVisibleAlbumCount, shouldLoadMoreDiscovery } from "@/lib/feed";

describe("feed helpers", () => {
  it("reveals additional albums without exceeding the available feed", () => {
    expect(nextVisibleAlbumCount(20, 46)).toBe(32);
    expect(nextVisibleAlbumCount(44, 46)).toBe(46);
  });

  it("loads another discovery page when all local feed albums are visible", () => {
    expect(shouldLoadMoreDiscovery(44, 46)).toBe(false);
    expect(shouldLoadMoreDiscovery(46, 46)).toBe(true);
    expect(shouldLoadMoreDiscovery(60, 46)).toBe(true);
  });
});
