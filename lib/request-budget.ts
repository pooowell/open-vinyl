import { createHash } from "node:crypto";
import { getDb } from "@/lib/db";
import { ApiError } from "@/lib/api";
export async function requestBudget(
  request: Request,
  kind: string,
  limit: number,
  seconds = 3600,
) {
  const ip =
    request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() ||
    (process.env.NODE_ENV !== "production" ? "local" : "unknown");
  const bucket = `${kind}:${createHash("sha256").update(ip).digest("hex").slice(0, 32)}`;
  const window = Math.floor(Date.now() / (seconds * 1000));
  const { rows } = await getDb().query(
    "INSERT INTO vinyl_api_budgets(bucket,window_id,count) VALUES($1,$2,1) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN vinyl_api_budgets.window_id=$2 THEN vinyl_api_budgets.count+1 ELSE 1 END,window_id=$2 RETURNING count",
    [bucket, window],
  );
  if (rows[0].count > limit)
    throw new ApiError("Too many requests. Please try again later.", 429);
}
