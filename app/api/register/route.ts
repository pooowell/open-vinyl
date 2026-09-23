import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { ApiError, apiError, json, readJson, sameOrigin } from "@/lib/api";
import { profileSchema, usernameSchema } from "@/lib/social";
import { requestBudget } from "@/lib/request-budget";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    await requestBudget(request, "signup", 5);
    const body = z
      .object({
        username: usernameSchema,
        password: z.string().min(12).max(128),
        displayName: z.string().trim().max(60),
        publicProfile: z.boolean(),
      })
      .parse(await readJson(request, 2048));
    const password = await hashPassword(body.password),
      id = randomUUID(),
      db = await getDb().connect();
    try {
      await db.query("BEGIN");
      await db.query(
        'INSERT INTO "user" (id,name,email,"emailVerified",username,"displayUsername","createdAt","updatedAt") VALUES($1,$2,$3,true,$4,$4,now(),now())',
        [
          id,
          body.displayName || body.username,
          `${body.username}@vinyl.invalid`,
          body.username,
        ],
      );
      await db.query(
        'INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',
        [randomUUID(), id, password],
      );
      await db.query("INSERT INTO vinyl_profiles(user_id,data) VALUES($1,$2)", [
        id,
        profileSchema.parse({
          displayName: body.displayName,
          visibility: body.publicProfile ? "public" : "private",
        }),
      ]);
      await db.query("COMMIT");
    } catch (e) {
      await db.query("ROLLBACK");
      if (e && typeof e === "object" && "code" in e && e.code === "23505")
        throw new ApiError("That username is already taken.", 409);
      throw e;
    } finally {
      db.release();
    }
    return json({ ok: true }, 201);
  } catch (e) {
    return apiError(e);
  }
}
