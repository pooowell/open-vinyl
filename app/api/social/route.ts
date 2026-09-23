import { z } from "zod";
import {
  apiError,
  json,
  optionalUser,
  readJson,
  requireUser,
  sameOrigin,
} from "@/lib/api";
import { getDb } from "@/lib/db";
import {
  readProfile,
  readFeed,
  updateProfile,
  setFollowing,
  people,
  blockUser,
} from "@/lib/social-db";
import { requestBudget } from "@/lib/request-budget";
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams,
      kind = params.get("kind"),
      db = getDb();
    const user =
      kind === "feed" || kind === "me" || kind === "blocks"
        ? await requireUser(request)
        : await optionalUser(request);
    if (kind === "feed") {
      const raw = params.get("cursor");
      const cursor = raw
        ? z
            .object({ time: z.iso.datetime(), id: z.uuid() })
            .parse(
              JSON.parse(
                Buffer.from(
                  z.string().max(300).parse(raw),
                  "base64url",
                ).toString(),
              ),
            )
        : undefined;
      return json(await readFeed(db, user!.id, cursor));
    }
    if (kind === "people")
      return json({
        people: await people(
          db,
          user?.id,
          (params.get("query") || "").slice(0, 100),
        ),
      });
    if (kind === "blocks")
      return json({
        users: (
          await db.query(
            'SELECT u.username FROM vinyl_blocks b JOIN "user" u ON u.id=b.blocked_id WHERE b.blocker_id=$1',
            [user!.id],
          )
        ).rows,
      });
    return json(
      await readProfile(
        db,
        kind === "me"
          ? user!.username
          : z.string().min(3).max(24).parse(params.get("username")),
        user?.id,
      ),
    );
  } catch (e) {
    return apiError(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = await requireUser(request);
    await requestBudget(request, "social-write", 240);
    const body = z
      .discriminatedUnion("kind", [
        z.object({
          kind: z.literal("profile"),
          profile: z.unknown(),
          version: z.number().int().positive(),
        }),
        z.object({
          kind: z.literal("follow"),
          username: z.string().min(3).max(24),
          following: z.boolean(),
        }),
        z.object({
          kind: z.literal("block"),
          username: z.string().min(3).max(24),
          blocked: z.boolean(),
        }),
      ])
      .parse(await readJson(request, 10000));
    if (body.kind === "profile")
      return json({
        version: await updateProfile(
          getDb(),
          user.id,
          body.profile,
          body.version,
        ),
      });
    if (body.kind === "follow")
      await setFollowing(getDb(), user.id, body.username, body.following);
    if (body.kind === "block")
      await blockUser(getDb(), user.id, body.username, body.blocked);
    return json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
