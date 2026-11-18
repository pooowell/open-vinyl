import "server-only";
import { sql } from "./db";

export type Item = {
  id: number;
  album_id: string;
  release_id: number | null;
  barcode: string | null;
  title: string;
  artist: string | null;
  year: number | null;
  cover_url: string | null;
  pressing_label: string | null;
  added_at: Date;
};

export type PublicAccount = { id: number; handle: string; display_name: string | null };

export async function listItems(accountId: number): Promise<Item[]> {
  return sql<Item[]>`
    select id::int as id, album_id, release_id::int as release_id, barcode, title, artist, year,
           cover_url, pressing_label, added_at
      from app.collection_item where account_id = ${accountId}
     order by added_at desc`;
}

export async function addItem(
  accountId: number,
  item: Omit<Item, "id" | "added_at">,
): Promise<"added" | "already"> {
  const rows = await sql`
    insert into app.collection_item
      (account_id, album_id, release_id, barcode, title, artist, year, cover_url, pressing_label)
    values (${accountId}, ${item.album_id}, ${item.release_id}, ${item.barcode}, ${item.title},
            ${item.artist}, ${item.year}, ${item.cover_url}, ${item.pressing_label})
    on conflict do nothing
    returning id`;
  return rows.length ? "added" : "already";
}

export async function removeItem(accountId: number, itemId: number): Promise<void> {
  await sql`delete from app.collection_item where id = ${itemId} and account_id = ${accountId}`;
}

export async function accountByShareToken(token: string): Promise<PublicAccount | null> {
  const rows = await sql<PublicAccount[]>`
    select id::int as id, handle, display_name from app.account
     where share_token = ${token} and handle is not null`;
  return rows[0] ?? null;
}

export async function accountByHandle(handle: string): Promise<PublicAccount | null> {
  const rows = await sql<PublicAccount[]>`
    select id::int as id, handle, display_name from app.account where handle = ${handle.toLowerCase()}`;
  return rows[0] ?? null;
}

export async function setProfile(accountId: number, handle: string, displayName: string): Promise<string | null> {
  if (!/^[a-z0-9_]{3,20}$/.test(handle)) return "Use 3 to 20 lowercase letters, numbers or underscores.";
  try {
    await sql`update app.account set handle = ${handle}, display_name = ${displayName || null} where id = ${accountId}`;
    return null;
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return `@${handle} is taken.`;
    throw e;
  }
}

/** A new share link; the old one stops working. */
export async function rotateShareToken(accountId: number, token: string): Promise<void> {
  await sql`update app.account set share_token = ${token} where id = ${accountId}`;
}

// ------------------------------------------------------------------ friends

export type FriendRow = PublicAccount & { status: "accepted" | "incoming" | "outgoing"; records: number };

export async function listFriends(accountId: number): Promise<FriendRow[]> {
  return sql<FriendRow[]>`
    select a.id::int as id, a.handle, a.display_name,
           case when f.status = 'accepted' then 'accepted'
                when f.addressee_id = ${accountId} then 'incoming' else 'outgoing' end as status,
           (select count(*)::int from app.collection_item i where i.account_id = a.id) as records
      from app.friendship f
      join app.account a on a.id = case when f.requester_id = ${accountId} then f.addressee_id else f.requester_id end
     where ${accountId} in (f.requester_id, f.addressee_id)
     order by f.status, a.handle`;
}

export async function areFriends(a: number, b: number): Promise<boolean> {
  const rows = await sql`
    select 1 from app.friendship
     where status = 'accepted' and least(requester_id, addressee_id) = least(${a}::bigint, ${b}::bigint)
       and greatest(requester_id, addressee_id) = greatest(${a}::bigint, ${b}::bigint)`;
  return rows.length > 0;
}

export type FriendState = "self" | "none" | "outgoing" | "incoming" | "accepted";

export async function friendState(me: number, other: number): Promise<FriendState> {
  if (me === other) return "self";
  const rows = await sql<{ requester_id: number; status: string }[]>`
    select requester_id::int as requester_id, status from app.friendship
     where least(requester_id, addressee_id) = least(${me}::bigint, ${other}::bigint)
       and greatest(requester_id, addressee_id) = greatest(${me}::bigint, ${other}::bigint)`;
  if (!rows.length) return "none";
  if (rows[0].status === "accepted") return "accepted";
  return rows[0].requester_id === me ? "outgoing" : "incoming";
}

/** Ask to be friends. If they already asked you, this accepts instead. */
export async function requestFriend(me: number, other: number): Promise<FriendState> {
  const state = await friendState(me, other);
  if (state === "incoming") {
    await acceptFriend(me, other);
    return "accepted";
  }
  if (state === "none") {
    await sql`insert into app.friendship (requester_id, addressee_id) values (${me}, ${other}) on conflict do nothing`;
    return "outgoing";
  }
  return state;
}

export async function acceptFriend(me: number, requester: number): Promise<void> {
  await sql`
    update app.friendship set status = 'accepted', accepted_at = now()
     where requester_id = ${requester} and addressee_id = ${me} and status = 'pending'`;
}

/** Decline a request, cancel your own, or unfriend. */
export async function removeFriend(me: number, other: number): Promise<void> {
  await sql`
    delete from app.friendship
     where least(requester_id, addressee_id) = least(${me}::bigint, ${other}::bigint)
       and greatest(requester_id, addressee_id) = greatest(${me}::bigint, ${other}::bigint)`;
}

// ------------------------------------------------------------------ compare

export type Comparison = {
  both: { mine: Item; theirs: Item; samePressing: boolean }[];
  onlyMine: Item[];
  onlyTheirs: Item[];
};

/** Compare at album level: same album counts as shared even if the pressings differ. */
export function compare(mine: Item[], theirs: Item[]): Comparison {
  const theirsByAlbum = new Map<string, Item[]>();
  for (const t of theirs) theirsByAlbum.set(t.album_id, [...(theirsByAlbum.get(t.album_id) ?? []), t]);
  const mineAlbums = new Set(mine.map((m) => m.album_id));
  const seen = new Set<string>();
  const both: Comparison["both"] = [];
  const onlyMine: Item[] = [];
  for (const m of mine) {
    const matches = theirsByAlbum.get(m.album_id);
    if (!matches) onlyMine.push(m);
    else if (!seen.has(m.album_id)) {
      seen.add(m.album_id);
      const same = matches.find((t) => t.release_id && t.release_id === m.release_id);
      both.push({ mine: m, theirs: same ?? matches[0], samePressing: Boolean(same) });
    }
  }
  return { both, onlyMine, onlyTheirs: theirs.filter((t) => !mineAlbums.has(t.album_id)) };
}
