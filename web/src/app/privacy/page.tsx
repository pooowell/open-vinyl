import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Open Vinyl collects (very little), why, how long we keep it, and how to have it removed.",
  alternates: { canonical: "/privacy" },
};

const UPDATED = "2026-11-18";
const EMAIL = "hello@openvinyl.dev";

export default function Privacy() {
  return (
    <article className="mx-auto grid max-w-2xl gap-10 px-4 py-16 text-[0.9375rem] leading-relaxed text-muted">
      <header className="grid gap-2">
        <h1 className="headline text-5xl">Privacy</h1>
        <p className="font-mono text-xs text-faint">last updated {UPDATED}</p>
      </header>

      <Section title="the short version">
        <p>
          open vinyl collects as little as it can. there are no accounts and no tracking on this site. we keep your
          email address only if you sign up for announcements or write to us, and we never sell or share it.
        </p>
      </Section>

      <Section title="this website (openvinyl.dev)">
        <ul className="grid list-disc gap-2 pl-5">
          <li>no accounts, no cookies of our own, and no analytics.</li>
          <li>
            album covers load from the <A href="https://coverartarchive.org">cover art archive</A>, so your browser
            requests those images from them directly.
          </li>
          <li>our host, vercel, keeps standard request logs, which include ip addresses.</li>
        </ul>
      </Section>

      <Section title="the api (api.openvinyl.dev)">
        <ul className="grid list-disc gap-2 pl-5">
          <li>
            your ip address is used to apply rate limits. those counters live in memory and are never written to our
            database. our host, railway, keeps standard request logs that include ip addresses.
          </li>
          <li>if you were given an api key, we store a hash of it, never the key itself.</li>
          <li>
            if you send a correction through the contributions api, we keep what you send (the values, your
            app&apos;s submitter id, and any facts you include) and may publish the values under cc0.
          </li>
        </ul>
      </Section>

      <Section title="the docs (docs.openvinyl.dev)">
        <p>
          the documentation is hosted by mintlify, which may use its own cookies and analytics. see the{" "}
          <A href="https://www.mintlify.com/legal/privacy">mintlify privacy policy</A>.
        </p>
      </Section>

      <Section title="announcements">
        <p>
          if you sign up for announcements, we keep your email address with our email provider,{" "}
          <A href="https://resend.com/legal/privacy-policy">resend</A>, and use it only to send open vinyl news (new
          data, new endpoints, changes that affect you). every email has an unsubscribe link, or write to{" "}
          <A href={`mailto:${EMAIL}`}>{EMAIL}</A> and we&apos;ll remove you.
        </p>
      </Section>

      <Section title="when you email us">
        <p>
          bug reports and questions sent to <A href={`mailto:${EMAIL}`}>{EMAIL}</A> stay in our inbox (proton mail) so
          we can follow up. we don&apos;t add you to the announcements list unless you ask.
        </p>
      </Section>

      <Section title="your choices">
        <p>
          to see, correct or delete anything we hold about you, email <A href={`mailto:${EMAIL}`}>{EMAIL}</A>. we
          don&apos;t sell or share personal data.
        </p>
      </Section>

      <Section title="other apps">
        <p>
          apps built on the api, including vinyl destination, run separately and are covered by their own policies.
          this page is about open vinyl itself. see also the <Link href="/terms" className="text-ink underline decoration-faint underline-offset-2 hover:decoration-ink">terms</Link>.
        </p>
      </Section>

      <Section title="changes">
        <p>we may update this page. the date at the top shows the latest version.</p>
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
