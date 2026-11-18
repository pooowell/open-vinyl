import type { Metadata } from "next";
import Link from "next/link";
import { newShareLink, removeFromCollection } from "../actions";
import { RecordGrid } from "@/components/record-grid";
import { requireAccount } from "@/lib/auth";
import { listItems } from "@/lib/collection";
import { CopyLink } from "./copy-link";

export const metadata: Metadata = { title: "Collection" };

export default async function CollectionPage() {
  const account = await requireAccount("/collection");
  const items = await listItems(account.id);
  const shareUrl = `${process.env.APP_URL ?? "http://localhost:3000"}/c/${account.share_token}`;

  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Your collection</h1>
          <p className="text-secondary">
            @{account.handle} · {items.length} {items.length === 1 ? "record" : "records"}
          </p>
        </div>
        <Link href="/scan" className="btn-primary">Scan a record</Link>
      </div>

      <section className="grid gap-3 rounded-2xl border border-line bg-surface p-4">
        <div>
          <h2 className="font-medium">Share your collection</h2>
          <p className="text-sm text-secondary">
            Anyone with this link can see your collection. Signed-in friends see how it compares with theirs.
          </p>
        </div>
        <CopyLink url={shareUrl} />
        <form action={newShareLink}>
          <button className="text-xs text-secondary underline hover:text-foreground">Make a new link (the old one stops working)</button>
        </form>
      </section>

      <RecordGrid
        items={items}
        empty={
          <div className="grid justify-items-start gap-3 rounded-2xl border border-dashed border-line p-8">
            <p className="text-foreground">No records yet.</p>
            <p>Scan the barcode on the back of a sleeve to add your first one.</p>
            <Link href="/scan" className="btn-primary">Scan a record</Link>
          </div>
        }
        action={(item) => (
          <form action={removeFromCollection}>
            <input type="hidden" name="item_id" value={item.id} />
            <button className="text-xs text-secondary hover:text-foreground">Remove</button>
          </form>
        )}
      />
    </div>
  );
}
