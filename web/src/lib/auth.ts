import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "./db";
import { sendLoginEmail } from "./email";

const COOKIE = "ov_dev_session";
const SESSION_DAYS = 30;

export type Developer = { id: number; email: string; name: string | null; plan: string };

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const token = () => randomBytes(32).toString("base64url");

export function safeNext(next: unknown): string {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

/** Single-use sign-in link, 15 minutes, at most 5 per address per 15 minutes. */
export async function requestLoginLink(email: string, next: string): Promise<void> {
  const [{ recent }] = await sql<{ recent: number }[]>`
    select count(*)::int as recent from account.login_token
     where email = ${email} and created_at > now() - interval '15 minutes'`;
  if (recent >= 5) throw new Error("Too many sign-in links requested. Try again in a few minutes.");
  const t = token();
  await sql`
    insert into account.login_token (token_hash, email, next_path, expires_at)
    values (${sha256(t)}, ${email}, ${safeNext(next)}, now() + interval '15 minutes')`;
  const base = process.env.SITE_URL ?? "http://localhost:3001";
  await sendLoginEmail(email, `${base}/auth/verify?token=${encodeURIComponent(t)}`);
}

/** Use a link: creates the developer account on first sign-in. Returns where to go, or null. */
export async function verifyLoginLink(t: string): Promise<string | null> {
  const rows = await sql<{ email: string; next_path: string | null }[]>`
    update account.login_token set used_at = now()
     where token_hash = ${sha256(t)} and used_at is null and expires_at > now()
     returning email, next_path`;
  if (!rows.length) return null;
  const [dev] = await sql<{ id: number }[]>`
    insert into account.developer (email) values (${rows[0].email})
    on conflict (email) do update set email = excluded.email
    returning id::int as id`;
  const sid = token();
  await sql`
    insert into account.session (id_hash, developer_id, expires_at)
    values (${sha256(sid)}, ${dev.id}, now() + make_interval(days => ${SESSION_DAYS}))`;
  (await cookies()).set(COOKIE, sid, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
  });
  return safeNext(rows[0].next_path);
}

export async function getDeveloper(): Promise<Developer | null> {
  const sid = (await cookies()).get(COOKIE)?.value;
  if (!sid) return null;
  const rows = await sql<Developer[]>`
    select d.id::int as id, d.email, d.name, d.plan
      from account.session s join account.developer d on d.id = s.developer_id
     where s.id_hash = ${sha256(sid)} and s.expires_at > now() and d.disabled_at is null`;
  return rows[0] ?? null;
}

export async function requireDeveloper(next = "/dashboard"): Promise<Developer> {
  const dev = await getDeveloper();
  if (!dev) redirect(`/login?next=${encodeURIComponent(next)}`);
  return dev;
}

export async function signOut(): Promise<void> {
  const store = await cookies();
  const sid = store.get(COOKIE)?.value;
  if (sid) await sql`delete from account.session where id_hash = ${sha256(sid)}`;
  store.delete(COOKIE);
}
