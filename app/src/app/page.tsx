import Link from "next/link";
import { redirect } from "next/navigation";
import { getAccount } from "@/lib/auth";

export default async function Home() {
  const account = await getAccount();
  if (account?.handle) redirect("/collection");

  return (
    <section className="mx-auto flex max-w-xl flex-col items-start gap-8 py-12">
      <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
        Scan your records. Share the shelf.
      </h1>
      <p className="text-lg text-secondary">
        Point your phone at the barcode on the back of a sleeve and the album lands in your collection. Send your
        collection to friends and see what you both own, and what only one of you has.
      </p>
      <ol className="grid gap-3 text-secondary">
        <li><span className="text-foreground">1.</span> Sign in with a link sent to your email. No password.</li>
        <li><span className="text-foreground">2.</span> Scan barcodes, or type the digits under them.</li>
        <li><span className="text-foreground">3.</span> Share your link or add friends, then compare.</li>
      </ol>
      <Link href="/login" className="btn-primary px-6 py-3 text-base">Get started</Link>
    </section>
  );
}
