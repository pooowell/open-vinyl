import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import {
  readProfile,
  readFeed,
  setFollowing,
  updateProfile,
  blockUser,
  people,
} from "@/lib/social-db";
import { writeRecord, changeRecordPressing } from "@/lib/library-db";
import { profileSchema, safeReturnPath, usernameSchema } from "@/lib/social";
import { catalogSchema, newLibraryRecord } from "@/lib/library";
const database = new PGlite();
const db = {
  query: database.query.bind(database),
  connect: async () => ({ query: database.query.bind(database), release() {} }),
} as unknown as Pool;
const make = (id: number) => ({
  ...newLibraryRecord(
    catalogSchema.parse({
      id: `release:${id}`,
      releaseId: id,
      artist: "Sade",
      title: `Record ${id}`,
      source: "discogs",
    }),
  ),
  owned: true,
  shareActivity: true,
  notes: "PRIVATE NOTES",
  location: "PRIVATE SHELF",
  condition: "VG" as const,
  quantity: 3,
});
beforeAll(async () => {
  await database.exec(
    "CREATE TABLE \"user\" (id text PRIMARY KEY,username text); INSERT INTO \"user\" VALUES ('owner','jhn'),('friend','friend'),('other','other');",
  );
  await database.exec(readFileSync("db/001-library.sql", "utf8"));
  await writeRecord(db, "owner", make(1));
  await database.exec(readFileSync("db/002-social.sql", "utf8"));
});
afterAll(() => database.close());
describe("social privacy and activity", () => {
  it("migrates existing collections privately without creating old feed events", async () => {
    await expect(readProfile(db, "jhn")).rejects.toMatchObject({ status: 404 });
    const own = await readProfile(db, "jhn", "owner");
    expect(own.visibility).toBe("private");
    expect(own.records).toHaveLength(1);
    expect((await readFeed(db, "owner")).activities).toEqual([]);
  });
  it("publishes only a public allowlist and keeps wishlist private", async () => {
    await updateProfile(
      db,
      "owner",
      { visibility: "public", turntable: { model: "Test turntable" } },
      1,
    );
    await writeRecord(db, "owner", { ...make(2), owned: false, wanted: true });
    const profile = await readProfile(db, "jhn");
    expect(profile.records).toHaveLength(1);
    const json = JSON.stringify(profile);
    for (const text of [
      "PRIVATE",
      "condition",
      "quantity",
      "shareActivity",
      "sleeveCondition",
    ])
      expect(json).not.toContain(text);
    expect(profile.records[0]).toHaveProperty("rating", 0);
    await expect(
      updateProfile(db, "owner", { visibility: "private" }, 1),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("follows once and shows only new additions by followed public users", async () => {
    await setFollowing(db, "friend", "jhn", true);
    await setFollowing(db, "friend", "jhn", true);
    expect((await readProfile(db, "jhn")).followers).toBe(1);
    await writeRecord(db, "owner", make(3));
    expect(
      (await readFeed(db, "friend")).activities.map((a) => a.record.catalog.id),
    ).toEqual(["release:3"]);
    expect((await readFeed(db, "other")).activities).toHaveLength(0);
  });
  it("keeps quiet imports quiet, including imported reviews", async () => {
    await writeRecord(db, "owner", {
      ...make(4),
      shareActivity: false,
      rating: 4,
      publicReview: "Imported review",
    });
    expect((await readFeed(db, "friend")).activities).toHaveLength(1);
  });
  it("updates public reviews once and deletes the review event when cleared", async () => {
    const result = await database.query<{ data: object; version: number }>(
      "SELECT data,version FROM vinyl_records WHERE user_id='owner' AND id='release:3'",
    );
    let r = await writeRecord(db, "owner", {
      ...result.rows[0].data,
      version: result.rows[0].version,
      rating: 5,
      publicReview: "Great record",
    });
    expect((await readFeed(db, "friend")).activities).toHaveLength(2);
    r = await writeRecord(db, "owner", { ...r, publicReview: "Still great" });
    expect((await readFeed(db, "friend")).activities).toHaveLength(2);
    await writeRecord(db, "owner", { ...r, rating: 0, publicReview: "" });
    expect((await readFeed(db, "friend")).activities).toHaveLength(1);
  });
  it("revokes feed and profile access immediately when made private", async () => {
    await updateProfile(db, "owner", { visibility: "private" }, 2);
    expect((await readFeed(db, "friend")).activities).toHaveLength(0);
    await expect(readProfile(db, "jhn", "friend")).rejects.toMatchObject({
      status: 404,
    });
    expect(await people(db, "friend")).toHaveLength(0);
    await updateProfile(db, "owner", { visibility: "public" }, 3);
  });
  it("blocks symmetrically, removes follows, and permits unblocking", async () => {
    await blockUser(db, "friend", "jhn", true);
    await expect(readProfile(db, "jhn", "friend")).rejects.toMatchObject({
      status: 404,
    });
    expect((await readFeed(db, "friend")).activities).toHaveLength(0);
    await expect(setFollowing(db, "friend", "jhn", true)).rejects.toMatchObject(
      { status: 404 },
    );
    expect((await readProfile(db, "jhn")).followers).toBe(0);
    await blockUser(db, "friend", "jhn", false);
    await setFollowing(db, "friend", "jhn", true);
  });
  it("retains a stable public permalink and activity when resolving a pressing", async () => {
    const catalog = catalogSchema.parse({
      id: "album:gift",
      artist: "Gift",
      title: "Gift",
      source: "manual",
    });
    const draft = await writeRecord(db, "owner", {
      ...newLibraryRecord(catalog),
      owned: true,
      shareActivity: true,
    });
    const before = (await readProfile(db, "jhn")).records.find(
      (r) => r.catalog.id === draft.id,
    )!;
    const pressing = catalogSchema.parse({
      ...catalog,
      id: "release:99",
      releaseId: 99,
      source: "discogs",
    });
    await writeRecord(db, "owner", {
      ...newLibraryRecord(pressing),
      wanted: true,
    });
    const changed = await changeRecordPressing(
      db,
      "owner",
      draft.id,
      draft.version,
      pressing,
    );
    const after = (await readProfile(db, "jhn")).records.find(
      (r) => r.catalog.id === changed.id,
    )!;
    expect(after.id).toBe(before.id);
    expect(
      (await readFeed(db, "friend")).activities.filter(
        (a) => a.record.id === after.id,
      ),
    ).toHaveLength(1);
  });
  it("publishes one combined event when a new addition already has a review", async () => {
    await writeRecord(db, "owner", {
      ...make(250),
      rating: 5,
      publicReview: "New favorite",
    });
    expect(
      (await readFeed(db, "friend")).activities.filter(
        (a) => a.record.catalog.id === "release:250",
      ),
    ).toHaveLength(1);
  });
  it("paginates activity with identical timestamps without losing rows", async () => {
    for (let n = 100; n < 134; n++) await writeRecord(db, "owner", make(n));
    await database.query(
      "UPDATE vinyl_activity SET created_at='2026-09-22T00:00:00.123456Z'",
    );
    const first = await readFeed(db, "friend");
    const cursor = JSON.parse(
      Buffer.from(first.nextCursor!, "base64url").toString(),
    );
    expect(cursor.time).toContain("123456");
    const second = await readFeed(db, "friend", cursor);
    const total = Number(
      (
        await database.query<{ count: string }>(
          "SELECT count(*) FROM vinyl_activity",
        )
      ).rows[0].count,
    );
    expect(
      new Set([...first.activities, ...second.activities].map((a) => a.id))
        .size,
    ).toBe(total);
  });
});
it("rejects unsafe return URLs and invalid public usernames", () => {
  for (const value of [
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\nhttps://evil.example",
  ])
    expect(safeReturnPath(value)).toBe("/");
  expect(safeReturnPath("/u/jhn")).toBe("/u/jhn");
  expect(usernameSchema.safeParse("api").success).toBe(false);
  expect(usernameSchema.parse("Friend_1")).toBe("friend_1");
  expect(
    profileSchema.safeParse({ turntable: { url: "javascript:alert(1)" } })
      .success,
  ).toBe(false);
});
