import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "privacy",
  description: "What Open Vinyl collects (very little), why, and how to have it removed.",
  alternates: { canonical: "/privacy" },
};

const UPDATED = "2026-12-27";
const EMAIL = "hello@openvinyl.dev";

export default function Privacy() {
  return (
    <article className="mx-auto grid max-w-2xl gap-10 px-5 py-16 text-sm leading-relaxed text-secondary sm:text-[0.9375rem]">
      <header className="grid gap-2">
        <h1 className="headline text-4xl sm:text-5xl">Privacy</h1>
        <p className="font-mono text-xs text-faint">last updated {UPDATED}</p>
      </header>

      <Section title="the short version">
        <p>
          Open Vinyl (a <A href="https://tinyportal.studio">Tiny Portal LLC</A> project) collects as little as it can.
          There are no accounts and no tracking on this site. We keep your email address only if you write to us, and we
          never sell or share it.
        </p>
      </Section>

      <Section title="this website (openvinyl.dev)">
        <ul className="grid list-disc gap-2 pl-5">
          <li>No accounts, no cookies of our own, and no analytics.</li>
          <li>
            Album covers load from the <A href="https://coverartarchive.org">Cover Art Archive</A>, so your browser
            requests those images from them directly.
          </li>
          <li>Our host, Vercel, keeps standard request logs, which include IP addresses.</li>
        </ul>
      </Section>

      <Section title="the api (api.openvinyl.dev)">
        <ul className="grid list-disc gap-2 pl-5">
          <li>
            Your IP address is used to apply rate limits in ephemeral memory / Redis and is never written to our
            database. For operational monitoring and abuse prevention, we keep a 30-day rolling log of API requests
            containing a non-reversible salted hash of the caller&apos;s IP, coarse network headers (country, region,
            ASN), endpoint route, status code, latency, and User-Agent / Origin host, plus long-term hourly aggregates.
            Our hosting providers (Vercel, Neon, Upstash) also keep standard infrastructure logs.
          </li>
          <li>If you were given an API key, we store a hash of it, never the key itself.</li>
          <li>
            If you send a correction through the contributions API, we keep what you send (the values, your app&apos;s
            submitter ID, and any facts you include) and may publish the values under CC0.
          </li>
        </ul>
      </Section>

      <Section title="the docs (docs.openvinyl.dev)">
        <p>
          The documentation is hosted by Mintlify, which may use its own cookies and analytics. See the{" "}
          <A href="https://www.mintlify.com/legal/privacy">Mintlify privacy policy</A>.
        </p>
      </Section>

      <Section title="when you email us">
        <p>
          Bug reports and questions sent to <A href={`mailto:${EMAIL}`}>{EMAIL}</A> stay in our inbox so we can follow
          up. We don&apos;t add you to any list.
        </p>
      </Section>

      <Section title="your choices">
        <p>
          To see, correct, or delete anything we hold about you, email <A href={`mailto:${EMAIL}`}>{EMAIL}</A>. We
          don&apos;t sell or share personal data.
        </p>
      </Section>

      <Section title="other apps">
        <p>
          Apps built on the API, including <A href="https://cr8d.app">cr8d</A>, run separately and are covered by their
          own policies. This page is about Open Vinyl itself. See also the{" "}
          <Link href="/terms" className="text-foreground underline decoration-faint underline-offset-2 hover:decoration-foreground">
            terms
          </Link>
          .
        </p>
      </Section>

      <Section title="changes">
        <p>We may update this page. The date at the top shows the latest version.</p>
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
