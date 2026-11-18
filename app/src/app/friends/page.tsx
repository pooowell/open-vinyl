import type { Metadata } from "next";
import Link from "next/link";
import { acceptRequest, removeFriendship } from "../actions";
import { requireAccount } from "@/lib/auth";
import { listFriends, type FriendRow } from "@/lib/collection";
import { AddFriendForm } from "./add-friend-form";

export const metadata: Metadata = { title: "Friends" };

export default async function FriendsPage() {
  const account = await requireAccount("/friends");
  const rows = await listFriends(account.id);
  const incoming = rows.filter((r) => r.status === "incoming");
  const outgoing = rows.filter((r) => r.status === "outgoing");
  const friends = rows.filter((r) => r.status === "accepted");

  return (
    <div className="mx-auto grid max-w-2xl gap-10">
      <div className="grid gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">Friends</h1>
        <AddFriendForm />
        <p className="text-sm text-secondary">Your handle is <span className="text-foreground">@{account.handle}</span>. Or send your share link from your collection.</p>
      </div>

      {incoming.length > 0 && (
        <List title="Requests">
          {incoming.map((f) => (
            <Row key={f.id} f={f}>
              <ActionButton action={acceptRequest} id={f.id} primary>Accept</ActionButton>
              <ActionButton action={removeFriendship} id={f.id}>Decline</ActionButton>
            </Row>
          ))}
        </List>
      )}

      <List title={`Your friends (${friends.length})`} empty="No friends yet. Add someone by their handle above.">
        {friends.map((f) => (
          <Row key={f.id} f={f}>
            <Link href={`/friends/${f.handle}`} className="btn-primary px-3 py-1">Compare</Link>
            <ActionButton action={removeFriendship} id={f.id}>Remove</ActionButton>
          </Row>
        ))}
      </List>

      {outgoing.length > 0 && (
        <List title="Waiting for them">
          {outgoing.map((f) => (
            <Row key={f.id} f={f}>
              <ActionButton action={removeFriendship} id={f.id}>Cancel</ActionButton>
            </Row>
          ))}
        </List>
      )}
    </div>
  );
}

function List({ title, empty, children }: { title: string; empty?: string; children: React.ReactNode[] }) {
  return (
    <section className="grid gap-3">
      <h2 className="label">{title}</h2>
      {children.length ? <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">{children}</ul>
        : <p className="text-secondary">{empty}</p>}
    </section>
  );
}

function Row({ f, children }: { f: FriendRow; children: React.ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="truncate font-medium">{f.display_name || `@${f.handle}`}</p>
        <p className="truncate text-sm text-secondary">@{f.handle} · {f.records} {f.records === 1 ? "record" : "records"}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </li>
  );
}

function ActionButton({ action, id, primary, children }: { action: (f: FormData) => Promise<void>; id: number; primary?: boolean; children: React.ReactNode }) {
  return (
    <form action={action}>
      <input type="hidden" name="account_id" value={id} />
      <button className={primary ? "btn-primary px-3 py-1" : "btn-ghost px-3 py-1"}>{children}</button>
    </form>
  );
}
