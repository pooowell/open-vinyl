import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "./db";
import { sendLoginEmail } from "./email";

const SESSION_COOKIE = "ov_session";
const SESSION_DAYS = 30;
const LINK_MINUTES = 15;

export type Account = {
  id: number;
  email: string;
  handle: string | null;
  display_name: string | null;
  share_token: string;
};

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const token = () => randomBytes(32).toString("base64url");

/** Only allow redirects to paths on this site. */
export function safeNext(next: unknown): string {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/collection";
}

/** Create a single-use sign-in link and email it. Rate-limited per address. */
export async function requestLoginLink(email: string, next: string): Promise<void> {
  const [{ recent }] = await sql<{ recent: number }[]>`
    select count(*)::int as recent from app.login_token
     where email = ${email} and created_at > now() - interval '15 minutes'`;
  if (recent >= 5) throw new Error("Too many sign-in links requested. Try again in a few minutes.");

  const t = token();
  await sql`
    insert into app.login_token (token_hash, email, next_path, expires_at)
    values (${hash(t)}, ${email}, ${safeNext(next)}, now() + make_interval(mins => ${LINK_MINUTES}))`;
  const base = process.env.APP_URL ?? "http://localhost:3000";
  await sendLoginEmail(email, `${base}/auth/verify?token=${encodeURIComponent(t)}`);
}

/**
 * Use a sign-in link: mark it used, find or create the account, start a session.
 * Returns where to go next, or null if the link is invalid, used or expired.
 */
export async function verifyLoginLink(t: string): Promise<string | null> {
  const rows = await sql<{ email: string; next_path: string | null }[]>`
    update app.login_token set used_at = now()
     where token_hash = ${hash(t)} and used_at is null and expires_at > now()
     returning email, next_path`;
  if (!rows.length) return null;
  const { email, next_path } = rows[0];

  const [account] = await sql<{ id: number; handle: string | null }[]>`
    insert into app.account (email, share_token) values (${email}, ${token()})
    on conflict (email) do update set email = excluded.email
    returning id, handle`;

  const sid = token();
  await sql`
    insert into app.session (id_hash, account_id, expires_at)
    values (${hash(sid)}, ${account.id}, now() + make_interval(days => ${SESSION_DAYS}))`;
  (await cookies()).set(SESSION_COOKIE, sid, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
  });
  // New accounts pick a handle first, then continue where they were going.
  const next = safeNext(next_path);
  return account.handle ? next : `/welcome?next=${encodeURIComponent(next)}`;
}

/** The signed-in account, or null. */
export async function getAccount(): Promise<Account | null> {
  const sid = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!sid) return null;
  const rows = await sql<Account[]>`
    select a.id::int as id, a.email, a.handle, a.display_name, a.share_token
      from app.session s join app.account a on a.id = s.account_id
     where s.id_hash = ${hash(sid)} and s.expires_at > now()`;
  return rows[0] ?? null;
}

/** The signed-in account with a handle; otherwise redirect to sign in or pick a handle. */
export async function requireAccount(nextPath: string): Promise<Account & { handle: string }> {
  const account = await getAccount();
  if (!account) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  if (!account.handle) redirect(`/welcome?next=${encodeURIComponent(nextPath)}`);
  return account as Account & { handle: string };
}

export async function signOut(): Promise<void> {
  const store = await cookies();
  const sid = store.get(SESSION_COOKIE)?.value;
  if (sid) await sql`delete from app.session where id_hash = ${hash(sid)}`;
  store.delete(SESSION_COOKIE);
}
