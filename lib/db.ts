import { Pool } from "pg";

const globalDb = globalThis as unknown as { vinylPool?: Pool };
export function databaseConfigured() {
  return Boolean(process.env.DATABASE_URL && process.env.BETTER_AUTH_SECRET);
}
export function localPreviewEnabled() {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.ALLOW_LOCAL_LIBRARY === "true" &&
    !databaseConfigured()
  );
}
export function getDb() {
  if (!process.env.DATABASE_URL) throw new Error("Database is not configured.");
  if (!globalDb.vinylPool) {
    globalDb.vinylPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 10000,
    });
    globalDb.vinylPool.on("error", () =>
      console.error("An idle database connection closed."),
    );
  }
  return globalDb.vinylPool;
}
