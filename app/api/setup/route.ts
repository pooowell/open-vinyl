import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import { ownerUsername } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { ApiError, apiError, json, readJson, sameOrigin } from "@/lib/api";

export async function POST(request: Request) {
  try {
    // Owner creation is available only on the operator's local development server.
    // Public deployments use the separate, rate-limited registration route.
    if (
      process.env.NODE_ENV !== "development" ||
      !["localhost", "127.0.0.1"].includes(new URL(request.url).hostname)
    )
      throw new ApiError("Account setup is closed.", 403);
    sameOrigin(request);
    const { password } = z
      .object({ password: z.string().min(12).max(128) })
      .parse(await readJson(request, 2048));
    const hash = await hashPassword(password);
    const client = await getDb().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(854921)");
      const exists = await client.query('SELECT id FROM "user" LIMIT 1');
      if (exists.rows.length)
        throw new ApiError(
          "Your account is already set up. Sign in instead.",
          409,
        );
      const id = randomUUID(),
        username = ownerUsername();
      // Better Auth requires an internal unique email field; no mail is sent or required.
      await client.query(
        'INSERT INTO "user" (id, name, email, "emailVerified", username, "displayUsername", "createdAt", "updatedAt") VALUES ($1,$2,$3,true,$2,$2,now(),now())',
        [id, username, `${username}@vinyl.invalid`],
      );
      await client.query(
        'INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") VALUES ($1,$2,\'credential\',$2,$3,now(),now())',
        [randomUUID(), id, hash],
      );
      await client.query("INSERT INTO vinyl_profiles(user_id) VALUES($1)", [
        id,
      ]);
      await client.query("COMMIT");
      return json({ ok: true });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    return apiError(error);
  }
}
