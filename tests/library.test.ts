import { describe, expect, it } from "vitest";
import {
  applyLibraryAction,
  catalogSchema,
  createLibraryExport,
  mergeImportedRecord,
  newLibraryRecord,
  parseLibraryImport,
  recordSchema,
} from "@/lib/library";
const catalog = catalogSchema.parse({
  id: "release:1",
  releaseId: 1,
  artist: "Radiohead",
  title: "In Rainbows",
  source: "discogs",
});

describe("private library", () => {
  it("moves a wished-for record into the collection in one action", () => {
    const wanted = {
      ...newLibraryRecord(catalog),
      wanted: true,
      notes: "Find the 45 rpm edition",
    };
    const owned = applyLibraryAction(wanted, "owned");
    expect(owned).toMatchObject({
      owned: true,
      wanted: false,
      dismissed: false,
      notes: wanted.notes,
    });
    expect(wanted.owned).toBe(false);
  });
  it("keeps distinct pressings and merges repeated exact-release imports", () => {
    const first = {
      ...newLibraryRecord(catalog),
      owned: true,
      notes: "Gift",
      quantity: 2,
    };
    const second = {
      ...newLibraryRecord({ ...catalog, id: "release:2", releaseId: 2 }),
      wanted: true,
    };
    const preview = parseLibraryImport(
      createLibraryExport([first, first, second]),
    );
    expect(preview.records).toHaveLength(2);
    expect(preview.duplicates).toBe(1);
    expect(mergeImportedRecord(first, first)).toEqual(first);
  });
  it("preserves existing notes, condition and larger copy count during imports", () => {
    const current = {
      ...newLibraryRecord(catalog),
      owned: true,
      notes: "My notes",
      condition: "NM" as const,
      quantity: 2,
      version: 8,
    };
    const incoming = {
      ...newLibraryRecord(catalog),
      notes: "Other notes",
      location: "Shelf A",
      quantity: 1,
    };
    expect(mergeImportedRecord(current, incoming)).toMatchObject({
      version: 8,
      notes: "My notes",
      condition: "NM",
      location: "Shelf A",
      quantity: 2,
    });
  });
  it("never trusts a legacy guessed pressing or imports unsaved suggestions", () => {
    const preview = parseLibraryImport({
      albums: {
        a: {
          id: "discogs-1",
          artist: "Radiohead",
          title: "In Rainbows",
          status: "owned",
          source: "discogs",
          discogsReleaseId: 1,
        },
        b: {
          id: "radiohead-kid-a",
          artist: "Radiohead",
          title: "Kid A",
          status: "want",
          source: "spotify",
          discogsReleaseId: 2,
        },
        c: {
          id: "suggestion",
          artist: "Other",
          title: "Suggestion",
          source: "discogs",
        },
      },
    });
    expect(preview.records.map((r) => r.catalog.releaseId)).toEqual([
      1,
      undefined,
    ]);
    expect(preview).toMatchObject({ unresolved: 1, skipped: 1 });
  });
  it("roundtrips notes and states without loss", () => {
    const original = {
      ...newLibraryRecord(catalog),
      owned: true,
      wanted: true,
      notes: "Unicode: Café • 日本",
      condition: "VG+" as const,
      location: "A",
      quantity: 3,
      version: 5,
    };
    expect(
      parseLibraryImport(
        JSON.parse(JSON.stringify(createLibraryExport([original]))),
      ).records,
    ).toEqual([original]);
  });
  it("rejects invalid quantities, mismatched identities and untrusted images", () => {
    expect(
      recordSchema.safeParse({ ...newLibraryRecord(catalog), quantity: 0 })
        .success,
    ).toBe(false);
    expect(
      recordSchema.safeParse({ ...newLibraryRecord(catalog), id: "different" })
        .success,
    ).toBe(false);
    expect(
      catalogSchema.safeParse({ ...catalog, image: "http://127.0.0.1/private" })
        .success,
    ).toBe(false);
    expect(() => parseLibraryImport({ albums: [] })).toThrow();
  });
});
