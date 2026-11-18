import Link from "next/link";

export default function NotFound() {
  return (
    <section className="mx-auto grid max-w-sm gap-4 py-16 text-center">
      <h1 className="text-2xl font-semibold">Nothing here</h1>
      <p className="text-secondary">The link may be old, or the collection isn&apos;t shared with you.</p>
      <Link href="/" className="btn-ghost justify-self-center">Go home</Link>
    </section>
  );
}
