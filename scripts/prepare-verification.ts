/** Creates a disposable database for end-to-end checks. Never touches the owner’s records. */
import { loadEnvConfig } from "@next/env";
import { Pool } from "pg";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";

async function main() {
  loadEnvConfig(process.cwd());
  const name = `vinyl_verify_${Date.now()}`;
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = `/${name}`;
  const env = {
    ...process.env,
    DATABASE_URL: url.href,
    BETTER_AUTH_URL: "http://localhost:3008",
    BETTER_AUTH_SECRET: randomUUID() + randomUUID(),
  };
  execFileSync(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", "scripts/migrate.ts"],
    { env, stdio: "inherit" },
  );
  const db = new Pool({ connectionString: url.href });
  try {
    const id = randomUUID();
    await db.query(
      'INSERT INTO "user" (id,name,email,"emailVerified",username,"displayUsername","createdAt","updatedAt") VALUES ($1,\'Test owner\',\'test@vinyl.invalid\',true,\'jhn\',\'jhn\',now(),now())',
      [id],
    );
    await db.query("INSERT INTO vinyl_profiles(user_id) VALUES($1)", [id]);
    await db.query(
      'INSERT INTO account (id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES ($1,$2,\'credential\',$2,$3,now(),now())',
      [randomUUID(), id, await hashPassword("Vinyl-test-fixture-2026!")],
    );
  } finally {
    await db.end();
  }
  const config = [
    "DATABASE_URL",
    "BETTER_AUTH_URL",
    "BETTER_AUTH_SECRET",
    "DISCOGS_TOKEN",
  ]
    .map((key) => `${key}=${env[key as keyof typeof env] || process.env[key]}`)
    .join("\n");
  writeFileSync(".env.verification.local", config + "\n", { mode: 0o600 });
  console.log(
    "Disposable verification database ready. Start on port 3008 using .env.verification.local.",
  );
}
main().catch((error) => {
  console.error(error.name, "Verification setup failed.");
  process.exitCode = 1;
});
