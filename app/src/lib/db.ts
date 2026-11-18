import "server-only";
import postgres from "postgres";

// One pool per server process. In dev, hot reloads would otherwise open a new pool each time.
const globalForDb = globalThis as unknown as { sql?: postgres.Sql };

export const sql =
  globalForDb.sql ??
  postgres(process.env.DATABASE_URL ?? "postgresql://localhost/openvinyl", {
    max: 5,
    transform: { undefined: null },
  });

if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;
