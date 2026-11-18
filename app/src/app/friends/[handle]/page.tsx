import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ComparisonView } from "@/components/comparison";
import { requireAccount } from "@/lib/auth";
import { accountByHandle, areFriends, compare, listItems } from "@/lib/collection";

export const metadata: Metadata = { title: "Compare" };

// Compare with a friend. Only friends can open each other's collections by handle.
export default async function CompareWithFriend({ params }: PageProps<"/friends/[handle]">) {
  const { handle } = await params;
  const me = await requireAccount(`/friends/${handle}`);
  const friend = await accountByHandle(handle);
  if (!friend || !(await areFriends(me.id, friend.id))) notFound();
  const [mine, theirs] = await Promise.all([listItems(me.id), listItems(friend.id)]);
  const name = friend.display_name || `@${friend.handle}`;
  return (
    <div className="grid gap-8">
      <div>
        <Link href="/friends" className="text-sm text-secondary hover:text-foreground">← Friends</Link>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">You and {name}</h1>
        <p className="text-secondary">Matched by album, so different pressings of the same album count as shared.</p>
      </div>
      <ComparisonView comparison={compare(mine, theirs)} theirName={name} />
    </div>
  );
}
