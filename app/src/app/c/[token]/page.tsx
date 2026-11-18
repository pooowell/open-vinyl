import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { befriend } from "@/app/actions";
import { ComparisonView } from "@/components/comparison";
import { RecordGrid } from "@/components/record-grid";
import { getAccount } from "@/lib/auth";
import { accountByShareToken, compare, friendState, listItems } from "@/lib/collection";

export const metadata: Metadata = { title: "Shared collection", robots: { index: false } };

// A shared collection. Anyone with the link can view it; signed-in viewers also get a comparison.
export default async function SharedCollection({ params }: PageProps<"/c/[token]">) {
  const { token } = await params;
  const owner = await accountByShareToken(token);
  if (!owner) notFound();
  const viewer = await getAccount();
  const theirs = await listItems(owner.id);
  const name = owner.display_name || `@${owner.handle}`;

  if (viewer?.id === owner.id) {
    return (
      <div className="grid gap-6">
        <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-secondary">
          This is your share link, as others see it. <Link href="/collection" className="underline">Back to your collection</Link>
        </p>
        <Header name={name} handle={owner.handle} count={theirs.length} />
        <RecordGrid items={theirs} />
      </div>
    );
  }

  if (!viewer?.handle) {
    return (
      <div className="grid gap-8">
        <Header name={name} handle={owner.handle} count={theirs.length} />
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-4">
          <p className="flex-1 text-secondary">Have records too? Sign in to see what you both own.</p>
          <Link href={`/login?next=/c/${token}`} className="btn-primary">Compare with mine</Link>
        </div>
        <RecordGrid items={theirs} empty="No records yet." />
      </div>
    );
  }

  const [mine, state] = await Promise.all([listItems(viewer.id), friendState(viewer.id, owner.id)]);
  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Header name={name} handle={owner.handle} count={theirs.length} />
        <FriendButton state={state} accountId={owner.id} path={`/c/${token}`} />
      </div>
      <ComparisonView comparison={compare(mine, theirs)} theirName={name} />
    </div>
  );
}

function Header({ name, handle, count }: { name: string; handle: string; count: number }) {
  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight">{name}&apos;s collection</h1>
      <p className="text-secondary">@{handle} · {count} {count === 1 ? "record" : "records"}</p>
    </div>
  );
}

function FriendButton({ state, accountId, path }: { state: string; accountId: number; path: string }) {
  if (state === "accepted") return <span className="text-sm text-secondary">Friends ✓</span>;
  if (state === "outgoing") return <span className="text-sm text-secondary">Friend request sent</span>;
  return (
    <form action={befriend}>
      <input type="hidden" name="account_id" value={accountId} />
      <input type="hidden" name="path" value={path} />
      <button className="btn-ghost">{state === "incoming" ? "Accept friend request" : "Add friend"}</button>
    </form>
  );
}
