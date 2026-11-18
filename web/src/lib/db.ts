import "server-only";
import postgres from "postgres";

const globalForDb = globalThis as unknown as { sql?: postgres.Sql };

export const sql =
  globalForDb.sql ??
  postgres(process.env.DATABASE_URL ?? "postgresql://localhost/openvinyl", { max: 5, transform: { undefined: null } });

if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;
