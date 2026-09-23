import type { Pool } from "pg";
import { ApiError } from "@/lib/api";
import { recordSchema } from "@/lib/library";
import {
  profileSchema,
  type Profile,
  type PublicRecord,
  type Activity,
} from "@/lib/social";
export function publicRecord(id: string, value: unknown): PublicRecord {
  const r = recordSchema.parse(value);
  return {
    id,
    catalog: r.catalog,
    owned: r.owned,
    wanted: r.wanted,
    rating: r.rating,
    publicReview: r.publicReview,
    addedAt: r.addedAt,
  };
}
export async function blocked(db: Pool, a: string, b: string) {
  if (a === b) return false;
  return (
    (
      await db.query(
        "SELECT 1 FROM vinyl_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)",
        [a, b],
      )
    ).rows.length > 0
  );
}
export async function profileOwner(
  db: Pool,
  username: string,
  viewerId?: string,
) {
  const { rows } = await db.query(
    'SELECT u.id,u.username,p.data,p.version FROM "user" u JOIN vinyl_profiles p ON p.user_id=u.id WHERE u.username=$1',
    [username.toLowerCase()],
  );
  const owner = rows[0];
  if (!owner) throw new ApiError("Profile not found.", 404);
  const fields = profileSchema.parse(owner.data);
  if (
    owner.id !== viewerId &&
    (fields.visibility !== "public" ||
      (viewerId && (await blocked(db, viewerId, owner.id))))
  )
    throw new ApiError("This profile is private or unavailable.", 404);
  return { ...owner, fields };
}
export async function readProfile(
  db: Pool,
  username: string,
  viewerId?: string,
): Promise<Profile> {
  const owner = await profileOwner(db, username, viewerId),
    isSelf = owner.id === viewerId;
  const [records, counts, media] = await Promise.all([
    db.query(
      "SELECT social_id,data FROM vinyl_records WHERE user_id=$1 AND (data->>'owned'='true' OR ($2 AND data->>'wanted'='true')) ORDER BY created_at DESC LIMIT 5000",
      [owner.id, isSelf || owner.fields.showWishlist],
    ),
    db.query(
      "SELECT (SELECT count(*)::integer FROM vinyl_follows WHERE followed_id=$1) AS followers,(SELECT count(*)::integer FROM vinyl_follows WHERE follower_id=$1) AS following_count,EXISTS(SELECT 1 FROM vinyl_follows WHERE follower_id=$2 AND followed_id=$1) AS following",
      [owner.id, viewerId || null],
    ),
    db.query(
      "SELECT kind,updated_at FROM vinyl_profile_media WHERE user_id=$1",
      [owner.id],
    ),
  ]);
  return {
    ...owner.fields,
    username: owner.username,
    version: owner.version,
    isSelf,
    following: counts.rows[0].following,
    followers: counts.rows[0].followers,
    followingCount: counts.rows[0].following_count,
    media: Object.fromEntries(
      media.rows.map((r) => [
        r.kind,
        `/api/profile-media?username=${encodeURIComponent(owner.username)}&kind=${r.kind}&v=${new Date(r.updated_at).getTime()}`,
      ]),
    ),
    records: records.rows.map((r) => publicRecord(r.social_id, r.data)),
  };
}
export async function updateProfile(
  db: Pool,
  userId: string,
  value: unknown,
  version: number,
) {
  const data = profileSchema.parse(value);
  const result = await db.query(
    "UPDATE vinyl_profiles SET data=$2,version=version+1,updated_at=now() WHERE user_id=$1 AND version=$3 RETURNING version",
    [userId, data, version],
  );
  if (!result.rows.length)
    throw new ApiError(
      "Your profile changed in another tab. Reload it before saving.",
      409,
    );
  return result.rows[0].version as number;
}
export async function setFollowing(
  db: Pool,
  userId: string,
  username: string,
  following: boolean,
) {
  if (!following) {
    await db.query(
      'DELETE FROM vinyl_follows WHERE follower_id=$1 AND followed_id IN (SELECT id FROM "user" WHERE username=$2)',
      [userId, username],
    );
    return;
  }
  const target = await profileOwner(db, username, userId);
  if (target.id === userId) throw new ApiError("You can’t follow yourself.");
  if (following)
    await db.query(
      "INSERT INTO vinyl_follows(follower_id,followed_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
      [userId, target.id],
    );
  else
    await db.query(
      "DELETE FROM vinyl_follows WHERE follower_id=$1 AND followed_id=$2",
      [userId, target.id],
    );
}
export async function readFeed(
  db: Pool,
  userId: string,
  cursor?: { time: string; id: string },
): Promise<{ activities: Activity[]; nextCursor: string | null }> {
  const { rows } = await db.query(
    `SELECT a.id,a.kind,a.created_at,to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time,r.social_id,r.data,u.username,p.data AS profile,
 EXISTS(SELECT 1 FROM vinyl_profile_media m WHERE m.user_id=u.id AND kind='avatar') AS avatar
 FROM vinyl_activity a JOIN vinyl_records r ON r.social_id=a.record_id JOIN "user" u ON u.id=a.user_id JOIN vinyl_profiles p ON p.user_id=u.id
 WHERE p.data->>'visibility'='public' AND (a.user_id=$1 OR EXISTS(SELECT 1 FROM vinyl_follows f WHERE f.follower_id=$1 AND f.followed_id=a.user_id))
 AND NOT EXISTS(SELECT 1 FROM vinyl_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=a.user_id) OR (b.blocked_id=$1 AND b.blocker_id=a.user_id))
 AND (a.kind='added' AND r.data->>'owned'='true' OR a.kind='review' AND (r.data->>'owned'='true' OR r.data->>'wanted'='true' AND p.data->>'showWishlist'='true'))
 AND ($2::timestamptz IS NULL OR (a.created_at,a.id) < ($2::timestamptz,$3::uuid))
 ORDER BY a.created_at DESC,a.id DESC LIMIT 31`,
    [userId, cursor?.time || null, cursor?.id || null],
  );
  const page = rows.slice(0, 30);
  return {
    activities: page.map((r) => ({
      id: r.id,
      kind: r.kind,
      createdAt: new Date(r.created_at).toISOString(),
      username: r.username,
      displayName: profileSchema.parse(r.profile).displayName,
      avatar: r.avatar
        ? `/api/profile-media?username=${encodeURIComponent(r.username)}&kind=avatar`
        : undefined,
      record: publicRecord(r.social_id, r.data),
    })),
    nextCursor:
      rows.length > 30
        ? Buffer.from(
            JSON.stringify({
              time: page.at(-1).cursor_time,
              id: page.at(-1).id,
            }),
          ).toString("base64url")
        : null,
  };
}
export async function people(
  db: Pool,
  viewerId: string | undefined,
  query = "",
) {
  const { rows } = await db.query(
    `SELECT u.username,p.data,EXISTS(SELECT 1 FROM vinyl_profile_media m WHERE m.user_id=u.id AND kind='avatar') AS avatar,
 (SELECT count(*)::integer FROM vinyl_records r WHERE r.user_id=u.id AND r.data->>'owned'='true') AS records
 FROM vinyl_profiles p JOIN "user" u ON u.id=p.user_id WHERE p.data->>'visibility'='public' AND u.id<>coalesce($1,'')
 AND (u.username ILIKE $2 OR p.data->>'displayName' ILIKE $2)
 AND NOT EXISTS(SELECT 1 FROM vinyl_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=u.id) OR (b.blocked_id=$1 AND b.blocker_id=u.id))
 ORDER BY p.updated_at DESC LIMIT 24`,
    [viewerId || null, `%${query.replace(/[\\%_]/g, "\\$&")}%`],
  );
  return rows.map((r) => ({
    username: r.username,
    displayName: profileSchema.parse(r.data).displayName,
    bio: profileSchema.parse(r.data).bio,
    records: r.records,
    avatar: r.avatar
      ? `/api/profile-media?username=${encodeURIComponent(r.username)}&kind=avatar`
      : undefined,
  }));
}
export async function blockUser(
  db: Pool,
  userId: string,
  username: string,
  block: boolean,
) {
  const { rows } = await db.query('SELECT id FROM "user" WHERE username=$1', [
    username,
  ]);
  const target = rows[0];
  if (!target || target.id === userId)
    throw new ApiError("Profile not found.", 404);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    if (block) {
      await client.query(
        "INSERT INTO vinyl_blocks VALUES($1,$2) ON CONFLICT DO NOTHING",
        [userId, target.id],
      );
      await client.query(
        "DELETE FROM vinyl_follows WHERE (follower_id=$1 AND followed_id=$2) OR (follower_id=$2 AND followed_id=$1)",
        [userId, target.id],
      );
    } else
      await client.query(
        "DELETE FROM vinyl_blocks WHERE blocker_id=$1 AND blocked_id=$2",
        [userId, target.id],
      );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
export async function connections(
  db: Pool,
  username: string,
  kind: "followers" | "following",
  viewerId?: string,
) {
  const owner = await profileOwner(db, username, viewerId);
  const { rows } = await db.query(
    `SELECT u.username,p.data,EXISTS(SELECT 1 FROM vinyl_profile_media m WHERE m.user_id=u.id AND kind='avatar') AS avatar,
 (SELECT count(*)::integer FROM vinyl_records r WHERE r.user_id=u.id AND r.data->>'owned'='true') AS records
 FROM vinyl_follows f JOIN "user" u ON u.id=${kind === "followers" ? "f.follower_id" : "f.followed_id"} JOIN vinyl_profiles p ON p.user_id=u.id
 WHERE ${kind === "followers" ? "f.followed_id" : "f.follower_id"}=$1 AND p.data->>'visibility'='public'
 AND NOT EXISTS(SELECT 1 FROM vinyl_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=u.id) OR (b.blocked_id=$2 AND b.blocker_id=u.id))
 ORDER BY u.username LIMIT 200`,
    [owner.id, viewerId || null],
  );
  return rows.map((r) => ({
    username: r.username,
    displayName: profileSchema.parse(r.data).displayName,
    bio: profileSchema.parse(r.data).bio,
    records: r.records,
    avatar: r.avatar
      ? `/api/profile-media?username=${encodeURIComponent(r.username)}&kind=avatar`
      : undefined,
  }));
}
