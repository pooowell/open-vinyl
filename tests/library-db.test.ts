import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import {
  changeRecordPressing,
  readRecords,
  writeRecord,
} from "@/lib/library-db";
import { groupBarcodeResults } from "@/lib/pressings";
import { catalogSchema, newLibraryRecord } from "@/lib/library";
const database = new PGlite();
const db = database as unknown as Pool;
const transactionalDb = {
  connect: async () => ({ query: database.query.bind(database), release() {} }),
} as unknown as Pool;
const record = newLibraryRecord(
  catalogSchema.parse({
    id: "release:7",
    releaseId: 7,
    artist: "Sade",
    title: "Love Deluxe",
    source: "discogs",
  }),
);
beforeAll(async () => {
  await database.exec(
    "CREATE TABLE \"user\" (id text PRIMARY KEY); INSERT INTO \"user\" VALUES ('owner'), ('other');",
  );
  await database.exec(readFileSync("db/001-library.sql", "utf8"));
});
afterAll(async () => {
  await database.close();
});
describe("Postgres library persistence", () => {
  it("persists per owner and rejects a duplicate create", async () => {
    const saved = await writeRecord(db, "owner", { ...record, owned: true });
    expect(saved.version).toBe(1);
    expect(await readRecords(db, "other")).toEqual([]);
    expect(await readRecords(db, "owner")).toEqual([saved]);
    await expect(writeRecord(db, "owner", record)).rejects.toMatchObject({
      status: 409,
    });
  });
  it("allows only one competing update and keeps the successful notes", async () => {
    const [saved] = await readRecords(db, "owner");
    const results = await Promise.allSettled([
      writeRecord(db, "owner", { ...saved, notes: "first" }),
      writeRecord(db, "owner", { ...saved, notes: "second" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { status: 409 },
    });
    const [current] = await readRecords(db, "owner");
    expect(current).toMatchObject({ notes: "first", version: 2 });
  });
  it("cannot modify another owner’s record even with its id and version", async () => {
    const [saved] = await readRecords(db, "owner");
    await expect(
      writeRecord(db, "other", { ...saved, notes: "overwrite" }),
    ).rejects.toMatchObject({ status: 409 });
    const ownCopy = await writeRecord(db, "other", { ...record, wanted: true });
    expect(ownCopy.version).toBe(1);
    expect((await readRecords(db, "owner"))[0].notes).toBe("first");
  });
  it("rejects an id that conflicts with the selected pressing", async () => {
    await expect(
      writeRecord(db, "owner", {
        ...record,
        id: "release:8",
        catalog: { ...record.catalog, id: "release:8" },
      }),
    ).rejects.toThrow("Invalid record identity");
  });
  it("atomically resolves an album, preserves wishlist notes, and persists grading", async () => {
    const catalog = catalogSchema.parse({
      ...record.catalog,
      id: "release:123",
      releaseId: 123,
      masterId: 999,
    });
    const album = groupBarcodeResults([catalog], "093624952176")[0];
    const draft = await writeRecord(db, "owner", {
      ...newLibraryRecord(album),
      owned: true,
      setupPending: true,
      notes: "Gift",
      location: "Shelf B",
    });
    await writeRecord(db, "owner", {
      ...newLibraryRecord(catalog),
      wanted: true,
      notes: "Wishlist note",
    });
    const selected = await changeRecordPressing(
      transactionalDb,
      "owner",
      draft.id,
      draft.version,
      catalog,
    );
    expect(selected).toMatchObject({
      id: "release:123",
      owned: true,
      wanted: false,
      notes: "Gift\n\nWishlist note",
      location: "Shelf B",
      setupPending: false,
      condition: "",
      sealed: false,
    });
    expect(
      (await readRecords(db, "owner")).some((r) => r.id === draft.id),
    ).toBe(false);
    const graded = await writeRecord(db, "owner", {
      ...selected,
      condition: "VG+",
      sleeveCondition: "VG",
      setupPending: false,
    });
    expect(
      (await readRecords(db, "owner")).find((r) => r.id === graded.id),
    ).toEqual(graded);
    await expect(
      changeRecordPressing(
        transactionalDb,
        "owner",
        graded.id,
        selected.version,
        catalog,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("rolls back when a pressing is already owned and rejects another owner's resolution", async () => {
    const album = groupBarcodeResults(
      [{ ...record.catalog, masterId: 777 }],
      "093624952176",
    )[0];
    const draft = await writeRecord(db, "owner", {
      ...newLibraryRecord(album),
      owned: true,
      setupPending: true,
    });
    await expect(
      changeRecordPressing(
        transactionalDb,
        "owner",
        draft.id,
        draft.version,
        record.catalog,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      (await readRecords(db, "owner")).find((r) => r.id === draft.id),
    ).toEqual(draft);
    await expect(
      changeRecordPressing(
        transactionalDb,
        "other",
        draft.id,
        draft.version,
        record.catalog,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });
});
