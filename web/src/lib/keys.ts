import "server-only";
import { randomInt } from "node:crypto";
import { sql } from "./db";
import { sha256 } from "./auth";

// Same format and hashing as the API (src/openvinyl/keys.py): ov_live_ + 32 base62 characters.
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const MAX_KEYS = 10;

export type ApiKey = {
  id: number;
  name: string;
  prefix: string;
  created_at: Date;
  last_used_at: Date | null;
  revoked_at: Date | null;
  requests_30d: number;
};

export type Plan = { name: string; per_minute: number; per_day: number | null; description: string };

export async function listKeys(developerId: number): Promise<ApiKey[]> {
  return sql<ApiKey[]>`
    select k.id::int as id, k.name, k.prefix, k.created_at, k.last_used_at, k.revoked_at,
           coalesce((select sum(requests)::int from account.api_usage u
                      where u.key_id = k.id and u.day > current_date - 30), 0) as requests_30d
      from account.api_key k
     where k.developer_id = ${developerId}
     order by k.revoked_at is not null, k.created_at desc`;
}

/** Creates a key and returns it in full. This is the only time the full key exists outside the caller. */
export async function createKey(developerId: number, name: string): Promise<string> {
  const [{ active }] = await sql<{ active: number }[]>`
    select count(*)::int as active from account.api_key where developer_id = ${developerId} and revoked_at is null`;
  if (active >= MAX_KEYS) throw new Error(`You can have up to ${MAX_KEYS} active keys. Revoke one first.`);
  let key = "ov_live_";
  for (let i = 0; i < 32; i++) key += ALPHABET[randomInt(ALPHABET.length)];
  await sql`
    insert into account.api_key (developer_id, name, prefix, key_hash)
    values (${developerId}, ${name}, ${key.slice(0, 12)}, ${sha256(key)})`;
  return key;
}

export async function revokeKey(developerId: number, keyId: number): Promise<void> {
  await sql`
    update account.api_key set revoked_at = now()
     where id = ${keyId} and developer_id = ${developerId} and revoked_at is null`;
}

export async function getPlans(): Promise<Plan[]> {
  return sql<Plan[]>`select name, per_minute, per_day, description from account.plan order by per_day`;
}

/** Requests per day for the last 30 days, all of a developer's keys together. */
export async function usageByDay(developerId: number): Promise<{ day: string; requests: number; limited: number }[]> {
  return sql<{ day: string; requests: number; limited: number }[]>`
    select to_char(d.day, 'YYYY-MM-DD') as day,
           coalesce(sum(u.requests), 0)::int as requests, coalesce(sum(u.limited), 0)::int as limited
      from generate_series(current_date - 29, current_date, interval '1 day') as d(day)
      left join account.api_key k on k.developer_id = ${developerId}
      left join account.api_usage u on u.key_id = k.id and u.day = d.day
     group by d.day order by d.day`;
}
