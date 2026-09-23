import { databaseConfigured, getDb, localPreviewEnabled } from "@/lib/db";
import { getAuth, ownerUsername } from "@/lib/auth";
import { apiError, json } from "@/lib/api";

export async function GET(request: Request) {
  try {
    const common = {
      username: ownerUsername(),
      discogs: Boolean(process.env.DISCOGS_TOKEN),
    };
    if (!databaseConfigured())
      return json({
        ...common,
        mode: localPreviewEnabled() ? "local" : "unconfigured",
      });
    const session = await getAuth().api.getSession({
      headers: request.headers,
    });
    if (session?.user.username)
      return json({
        ...common,
        username: session.user.username,
        mode: "cloud",
      });
    if (
      process.env.NODE_ENV === "development" &&
      ["localhost", "127.0.0.1"].includes(new URL(request.url).hostname)
    ) {
      const { rows } = await getDb().query('SELECT id FROM "user" LIMIT 1');
      if (!rows.length) return json({ ...common, mode: "setup" });
    }
    return json({ ...common, mode: "login" });
  } catch (error) {
    return apiError(error);
  }
}
