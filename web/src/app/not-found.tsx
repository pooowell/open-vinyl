import Link from "next/link";

export default function NotFound() {
  return (
    <section className="mx-auto grid max-w-sm gap-4 px-4 py-20 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <Link href="/" className="btn-ghost justify-self-center">Go home</Link>
    </section>
  );
}
