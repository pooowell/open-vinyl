import { readFile } from "node:fs/promises";
import { loadEnvConfig } from "@next/env";
import { getMigrations } from "better-auth/db/migration";
import { getAuth } from "../lib/auth";
import { getDb } from "../lib/db";

async function main() {
  loadEnvConfig(process.cwd());
  const db = getDb();
  try {
    const plan = await getMigrations(getAuth().options);
    if (plan.unsafeChanges.length || plan.schemaProblems.length)
      throw new Error("Authentication migration requires review.");
    await plan.runMigrations();
    await db.query(
      await readFile(new URL("../db/001-library.sql", import.meta.url), "utf8"),
    );
    await db.query(
      await readFile(new URL("../db/002-social.sql", import.meta.url), "utf8"),
    );
    console.log("Authentication and vinyl library tables are ready.");
  } finally {
    await db.end();
  }
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Migration failed.");
  process.exitCode = 1;
});
