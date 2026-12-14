import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms and data license",
  description: "What you can do with Open Vinyl data (anything: it's CC0), how to use the API fairly, and what we keep.",
  alternates: { canonical: "/terms" },
};

const UPDATED = "2026-12-14";

export default function Terms() {
  return (
    <article className="mx-auto grid max-w-2xl gap-10 px-4 py-16 text-[0.9375rem] leading-relaxed text-muted">
      <header className="grid gap-2">
        <h1 className="headline text-5xl">Terms</h1>
        <p className="font-mono text-xs text-faint">last updated {UPDATED}</p>
      </header>

      <Section title="the short version">
        <p>
          the data is free to use for anything, including commercial use, with no attribution required. use the api
          fairly, don&apos;t try to get around the rate limits, and understand that it comes with no guarantees.
        </p>
      </Section>

      <Section title="the data: use it for anything">
        <p>
          open vinyl is built from open data:{" "}
          <A href="https://www.discogs.com/data/">discogs data dumps</A>,{" "}
          <A href="https://musicbrainz.org/doc/MusicBrainz_Database/Download">musicbrainz</A> core data and{" "}
          <A href="https://www.wikidata.org/">wikidata</A>, all released under{" "}
          <A href="https://creativecommons.org/publicdomain/zero/1.0/">cc0 1.0</A> (public domain).
        </p>
        <p>
          we release what we add on top (how pressings are grouped into albums, derived values, ids and the structure
          of api responses) under cc0 as well. so catalog data you get from the api is yours to use for any purpose:
          apps, research, ai training, commercial products, redistribution. attribution is appreciated (
          <span className="font-mono text-ink">data from open vinyl</span>) but not required.
        </p>
      </Section>

      <Section title="what isn't ours to give">
        <ul className="grid list-disc gap-2 pl-5">
          <li>
            <span className="text-ink">cover images</span> belong to their rights holders. the api links to the{" "}
            <A href="https://coverartarchive.org/">cover art archive</A>; it doesn&apos;t host or license the images.
            check their terms before you copy or republish them.
          </li>
          <li>
            <span className="text-ink">names and trademarks</span> of artists, labels and companies belong to their
            owners. open vinyl isn&apos;t affiliated with or endorsed by discogs, musicbrainz, wikidata, the cover art
            archive or any artist or label.
          </li>
        </ul>
      </Section>

      <Section title="using the api">
        <ul className="grid list-disc gap-2 pl-5">
          <li>no account or key is needed. requests are rate limited per ip address to keep the service fair.</li>
          <li>don&apos;t try to get around the limits: no rotating addresses, spoofing headers or spreading load across accounts.</li>
          <li>don&apos;t use the api to copy the whole catalog. look up what you need.</li>
          <li>don&apos;t use it to attack, overload or probe the service.</li>
          <li>we may block traffic that breaks these rules, and change the limits when we need to.</li>
        </ul>
      </Section>

      <Section title="no guarantees">
        <p>
          the data and the service are provided &quot;as is&quot;, without warranties of any kind. catalog data comes
          from community-edited sources and our own automated rules, so it can be incomplete or wrong. the service
          may change, slow down or stop at any time. to the extent the law allows, open vinyl isn&apos;t liable for
          any loss or damage from using the data or the service.
        </p>
      </Section>

      <Section title="privacy">
        <ul className="grid list-disc gap-2 pl-5">
          <li>there are no accounts, no cookies and no analytics on this site.</li>
          <li>
            the api uses your ip address to apply rate limits. those short-lived counters live in ephemeral memory /
            redis and aren&apos;t written to our catalog database. our hosting providers (vercel, neon, upstash) keep
            standard infrastructure logs that include ip addresses.
          </li>
          <li>
            if you submit a correction through the contributions api, we keep what you send (the values, your app&apos;s
            submitter id and any facts you include) and may publish it under cc0.
          </li>
          <li>we don&apos;t sell or share personal data. the full picture is on the <A href="/privacy">privacy page</A>.</li>
        </ul>
      </Section>

      <Section title="changes">
        <p>we may update these terms. the date at the top shows the latest version.</p>
      </Section>
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <h2 className="font-mono text-sm text-ink">{title}</h2>
      {children}
    </section>
  );
}

function A({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} className="text-ink underline decoration-faint underline-offset-2 hover:decoration-ink">
      {children}
    </a>
  );
}
