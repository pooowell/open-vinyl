import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms and data license",
  description: "What you can do with Open Vinyl data (anything: it's CC0), how to use the API fairly, and what we keep.",
  alternates: { canonical: "/terms" },
};

const UPDATED = "2026-12-25";

export default function Terms() {
  return (
    <article className="mx-auto grid max-w-2xl gap-10 px-5 py-16 text-sm leading-relaxed text-secondary sm:text-[0.9375rem]">
      <header className="grid gap-2">
        <h1 className="headline text-4xl sm:text-5xl">Terms</h1>
        <p className="font-mono text-xs text-faint">last updated {UPDATED}</p>
      </header>

      <Section title="the short version">
        <p>
          Open Vinyl is operated by <A href="https://tinyportal.studio">Tiny Portal LLC</A>. The data is free to use for
          anything, including commercial use, with no attribution required. Use the API fairly, don&apos;t try to get
          around the rate limits, and understand that it comes with no guarantees.
        </p>
      </Section>

      <Section title="the data: use it for anything">
        <p>
          Open Vinyl is built from open data:{" "}
          <A href="https://www.discogs.com/data/">Discogs data dumps</A> and{" "}
          <A href="https://musicbrainz.org/doc/MusicBrainz_Database/Download">MusicBrainz</A> core data, released under{" "}
          <A href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</A> (public domain).
        </p>
        <p>
          We release what we add on top (how pressings are grouped into albums, derived values, IDs, and the structure
          of API responses) under CC0 as well. Catalog data you get from the API is yours to use for any purpose: apps,
          research, AI training, commercial products, redistribution. Attribution is appreciated (
          <span className="font-mono text-foreground">data from Open Vinyl</span>) but not required.
        </p>
      </Section>

      <Section title="what isn't ours to give">
        <ul className="grid list-disc gap-2 pl-5">
          <li>
            <span className="text-foreground">Cover images</span> belong to their rights holders. The API links to the{" "}
            <A href="https://coverartarchive.org/">Cover Art Archive</A>; it doesn&apos;t host or license the images.
            Check their terms before you copy or republish them.
          </li>
          <li>
            <span className="text-foreground">Names and trademarks</span> of artists, labels, and companies belong to
            their owners. Open Vinyl isn&apos;t affiliated with or endorsed by Discogs, MusicBrainz, the Cover Art
            Archive, or any artist or label.
          </li>
        </ul>
      </Section>

      <Section title="using the api">
        <ul className="grid list-disc gap-2 pl-5">
          <li>No account or key is needed. Requests are rate limited per IP address to keep the service fair.</li>
          <li>Don&apos;t try to get around the limits: no rotating addresses, spoofing headers, or spreading load across accounts.</li>
          <li>Don&apos;t use the API to copy the whole catalog. Look up what you need.</li>
          <li>Don&apos;t use it to attack, overload, or probe the service.</li>
          <li>We may block traffic that breaks these rules, and change the limits when we need to.</li>
        </ul>
      </Section>

      <Section title="no guarantees">
        <p>
          The data and the service are provided &quot;as is&quot;, without warranties of any kind. Catalog data comes
          from community-edited sources and our own automated rules, so it can be incomplete or wrong. The service may
          change, slow down, or stop at any time. To the extent the law allows, Open Vinyl and Tiny Portal LLC
          aren&apos;t liable for any loss or damage from using the data or the service.
        </p>
      </Section>

      <Section title="privacy">
        <p>
          We don&apos;t sell or share personal data. Read the full details on the{" "}
          <Link href="/privacy" className="text-foreground underline decoration-faint underline-offset-2 hover:decoration-foreground">
            privacy page
          </Link>
          .
        </p>
      </Section>

      <Section title="changes">
        <p>We may update these terms. The date at the top shows the latest version.</p>
      </Section>
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <h2 className="font-mono text-xs uppercase tracking-wider text-foreground">{title}</h2>
      {children}
    </section>
  );
}

function A({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} className="text-foreground underline decoration-faint underline-offset-2 hover:decoration-foreground">
      {children}
    </a>
  );
}
