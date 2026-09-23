import { describe, expect, it } from "vitest";
import {
  catalogSchema,
  newLibraryRecord,
  parseLibraryImport,
  createLibraryExport,
} from "@/lib/library";
import {
  groupBarcodeResults,
  selectPressing,
  findLibraryRecord,
  pressingSummary,
} from "@/lib/pressings";
import { conditionEstimate, validMoney } from "@/lib/conditions";

const pressing = (id: number, masterId = 114267) =>
  catalogSchema.parse({
    id: `release:${id}`,
    releaseId: id,
    masterId,
    artist: "The Flaming Lips",
    title: "Yoshimi Battles the Pink Robots",
    country: "US",
    year: "2023",
    source: "discogs",
  });
describe("album-first barcode matching", () => {
  it("groups editions without pretending the first result is the owned pressing", () => {
    const results = groupBarcodeResults(
      [pressing(1), pressing(2), pressing(3), pressing(1)],
      "093624952176",
    );
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      id: "album:master:114267",
      barcode: "093624952176",
      pressingCount: 3,
    });
    expect(results[0].releaseId).toBeUndefined();
    expect(results[0].year).toBeUndefined();
    expect(results[0].country).toBeUndefined();
    expect(
      groupBarcodeResults([pressing(1), pressing(2, 999)], "093624952176"),
    ).toHaveLength(2);
  });
  it("recognizes an owned pressing when the same album is scanned again", () => {
    const album = groupBarcodeResults([pressing(1)], "093624952176")[0];
    const owned = { ...newLibraryRecord(pressing(1)), owned: true };
    expect(findLibraryRecord(album, [owned])).toEqual(owned);
  });
  it("recognizes existing copies for album-level Discover recommendations", () => {
    const catalog = catalogSchema.parse({
      ...pressing(1),
      id: "master:114267",
      releaseId: undefined,
    });
    const owned = { ...newLibraryRecord(pressing(1)), owned: true };
    const wanted = { ...newLibraryRecord(pressing(2)), wanted: true };
    expect(findLibraryRecord(catalog, [wanted, owned])).toEqual(owned);
    expect(findLibraryRecord(catalog, [wanted])).toEqual(wanted);
    // Exact releases remain separate copies when explicitly searched.
    expect(findLibraryRecord(pressing(3), [wanted, owned])).toBeUndefined();
  });
  it("keeps a saved album and its copy details through pressing selection and backup", () => {
    const album = groupBarcodeResults([pressing(1)], "093624952176")[0];
    const draft = {
      ...newLibraryRecord(album),
      owned: true,
      setupPending: true,
      notes: "Birthday gift",
      quantity: 2,
      location: "Shelf A",
    };
    const selected = selectPressing(draft, pressing(1));
    expect(selected).toMatchObject({
      id: "release:1",
      owned: true,
      notes: "Birthday gift",
      quantity: 2,
      location: "Shelf A",
      catalog: { barcode: "093624952176", releaseId: 1 },
    });
    const graded = {
      ...selected,
      sealed: true,
      sleeveCondition: "VG+" as const,
      setupPending: false,
    };
    expect(parseLibraryImport(createLibraryExport([graded])).records).toEqual([
      graded,
    ]);
  });
  it("does not overwrite an owned copy while merging a matching wishlist entry", () => {
    const album = groupBarcodeResults([pressing(1)], "093624952176")[0];
    const draft = { ...newLibraryRecord(album), owned: true, notes: "Gift" };
    const wanted = {
      ...newLibraryRecord(pressing(1)),
      wanted: true,
      notes: "Look for this edition",
    };
    expect(selectPressing(draft, pressing(1), wanted)).toMatchObject({
      owned: true,
      wanted: false,
      notes: "Gift\n\nLook for this edition",
    });
    expect(() =>
      selectPressing(draft, pressing(1), { ...wanted, owned: true }),
    ).toThrow("already in your collection");
  });
  it("surfaces distinguishing sleeve text before generic recording notes", () => {
    expect(
      pressingSummary({
        catalog: pressing(1),
        notes: "Recorded at a studio.\n\nMade in Germany\nCopyright 2011",
        companies: [],
        identifiers: [],
      }),
    ).toBe("Made in Germany");
  });
});
describe("condition-based estimates", () => {
  const prices = {
    "Mint (M)": { value: 35, currency: "USD" },
    "Very Good Plus (VG+)": { value: 21, currency: "USD" },
  };
  it("uses the selected grade and explicitly marks the sealed Mint assumption", () => {
    expect(conditionEstimate(prices, "VG+", false)).toEqual({
      grade: "VG+",
      estimate: prices["Very Good Plus (VG+)"],
      assumedMint: false,
    });
    expect(conditionEstimate(prices, "", true)).toEqual({
      grade: "M",
      estimate: prices["Mint (M)"],
      assumedMint: true,
    });
    expect(conditionEstimate(prices, "", false).estimate).toBeUndefined();
  });
  it("keeps missing prices unknown instead of assigning zero or another grade", () => {
    expect(conditionEstimate(prices, "G", false).estimate).toBeUndefined();
    for (const money of [
      null,
      {},
      { value: 0, currency: "USD" },
      { value: -10, currency: "USD" },
      { value: 30, currency: "bad" },
    ])
      expect(validMoney(money)).toBeUndefined();
    expect(validMoney({ value: 20, currency: "EUR" })).toEqual({
      value: 20,
      currency: "EUR",
    });
  });
});
