import type { Pool } from "pg";
import { ApiError } from "@/lib/api";
import {
  catalogSchema,
  catalogIdentity,
  recordSchema,
  type LibraryRecord,
} from "@/lib/library";
import { selectPressing } from "@/lib/pressings";

export async function readRecords(
  db: Pool,
  userId: string,
): Promise<LibraryRecord[]> {
  const result = await db.query(
    "SELECT data, version, updated_at FROM vinyl_records WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5001",
    [userId],
  );
  if (result.rows.length > 5000)
    throw new ApiError("This library exceeds the current 5,000-record limit.");
  return result.rows.map((row) =>
    recordSchema.parse({
      ...row.data,
      version: row.version,
      updatedAt: new Date(row.updated_at).toISOString(),
    }),
  );
}
export async function writeRecord(
  db: Pool,
  userId: string,
  value: unknown,
): Promise<LibraryRecord> {
  const record = recordSchema.parse(value);
  if (record.id !== catalogIdentity(record.catalog))
    throw new ApiError("Invalid record identity.");
  let result;
  if (record.version === 0) {
    result = await db.query(
      "INSERT INTO vinyl_records (user_id, id, data, version) VALUES ($1, $2, $3, 1) ON CONFLICT (user_id, id) DO NOTHING RETURNING data, version, updated_at",
      [userId, record.id, record],
    );
  } else {
    result = await db.query(
      "UPDATE vinyl_records SET data = $3, version = version + 1, updated_at = now() WHERE user_id = $1 AND id = $2 AND version = $4 RETURNING data, version, updated_at",
      [userId, record.id, record, record.version],
    );
  }
  if (!result.rows.length)
    throw new ApiError(
      "This record changed in another tab. Refresh your library and try again.",
      409,
    );
  const row = result.rows[0];
  return recordSchema.parse({
    ...row.data,
    version: row.version,
    updatedAt: new Date(row.updated_at).toISOString(),
  });
}

/** Resolve a saved album in one transaction, preserving the copy and any wishlist entry. */
export async function changeRecordPressing(
  db: Pool,
  userId: string,
  id: string,
  version: number,
  value: unknown,
) {
  const catalog = catalogSchema.parse(value);
  if (!catalog.releaseId)
    throw new ApiError("Choose a specific pressing first.");
  const targetId = `release:${catalog.releaseId}`;
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      "SELECT id, data, version FROM vinyl_records WHERE user_id = $1 AND id = ANY($2::text[]) ORDER BY id FOR UPDATE",
      [userId, [id, targetId]],
    );
    const source = rows.find((row) => row.id === id);
    if (!source || source.version !== version)
      throw new ApiError(
        "This record changed in another tab. Close this panel, refresh, and try again.",
        409,
      );
    const target = rows.find((row) => row.id === targetId && row.id !== id);
    if (target?.data.owned)
      throw new ApiError(
        "This pressing is already in your collection. Open that copy to update its condition or copy count.",
        409,
      );
    const next = selectPressing(
      recordSchema.parse({ ...source.data, version: source.version }),
      catalog,
      target
        ? recordSchema.parse({ ...target.data, version: target.version })
        : undefined,
    );
    // Keep the source row's stable social ID when its Discogs identity changes.
    if (target)
      await client.query(
        "DELETE FROM vinyl_records WHERE user_id=$1 AND id=$2",
        [userId, targetId],
      );
    const result = await client.query(
      "UPDATE vinyl_records SET id=$3,data=$4,version=$5,updated_at=now() WHERE user_id=$1 AND id=$2 RETURNING data,version,updated_at",
      [
        userId,
        id,
        targetId,
        next,
        Math.max(source.version, target?.version || 0) + 1,
      ],
    );
    await client.query("COMMIT");
    const row = result.rows[0];
    return recordSchema.parse({
      ...row.data,
      version: row.version,
      updatedAt: new Date(row.updated_at).toISOString(),
    });
  } catch (error) {
    await client.query("ROLLBACK");
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "23505"
    )
      throw new ApiError(
        "This pressing was just added in another tab. Refresh your library and try again.",
        409,
      );
    throw error;
  } finally {
    client.release();
  }
}
