import Link from "next/link";
import { getPlans } from "@/lib/keys";

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";
const API = "https://api.openvinyl.dev";

export default async function Home() {
  const plans = await getPlans();
  return (
    <>
      <section className="mx-auto grid max-w-5xl gap-10 px-4 py-16 md:grid-cols-[1fr_1.1fr] md:items-center">
        <div className="grid gap-6">
          <p className="eyebrow">Open data API for records</p>
          <h1 className="text-4xl font-semibold tracking-tight text-balance md:text-5xl">
            Every vinyl pressing, one barcode away.
          </h1>
          <p className="text-lg text-muted">
            Open Vinyl groups 8.1 million vinyl pressings into 3.9 million albums, built from open data. Send a barcode, a
            catalog number, a runout etching or a cover photo, and get back the album, with the pressings that match.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/login?next=/dashboard" className="btn-primary px-5 py-2.5 text-base">Get a free API key</Link>
            <a href={DOCS} className="btn-ghost px-5 py-2.5 text-base">Read the docs</a>
          </div>
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl bg-code text-code-ink shadow-sm">
          <div className="flex gap-1.5 border-b border-white/10 px-4 py-2.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-white/20" /><span className="h-2.5 w-2.5 rounded-full bg-white/20" /><span className="h-2.5 w-2.5 rounded-full bg-white/20" />
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed"><code>{`curl ${API}/v1/albums?barcode=889854626310 \\
  -H "Authorization: Bearer $OPEN_VINYL_KEY"`}</code></pre>
          <pre className="overflow-x-auto border-t border-white/10 p-4 font-mono text-[13px] leading-relaxed text-code-ink/85"><code>{`{
  "match": "one_pressing",
  "albums": [{
    "id": "m264742",
    "artist": "Arcade Fire",
    "title": "The Suburbs",
    "year": 2010,
    "pressings": {
      "matched": 1, "of_vinyl_versions": 6,
      "items": [{ "id": 11346765, "country": "UK, Europe & US",
                  "year": 2017, "label": [{ "name": "Columbia" }] }]
    }
  }]
}`}</code></pre>
        </div>
      </section>

      <section className="border-y border-line bg-surface">
        <dl className="mx-auto grid max-w-5xl grid-cols-2 gap-6 px-4 py-10 md:grid-cols-4">
          {[
            ["8.1M", "vinyl pressings"],
            ["3.9M", "albums"],
            ["99.2%", "of barcodes land on one album"],
            ["4.9M", "gaps filled by tested rules"],
          ].map(([n, label]) => (
            <div key={label}>
              <dt className="text-3xl font-semibold tabular-nums">{n}</dt>
              <dd className="text-sm text-muted">{label}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mx-auto grid max-w-5xl gap-8 px-4 py-16 md:grid-cols-3">
        <Feature title="Album first">
          Lookups return the album. Pressings come along for apps that care which one it is, with facets to narrow down
          the rest.
        </Feature>
        <Feature title="Every value has a source">
          Discogs, MusicBrainz, Wikidata, derived rules and contributions are kept apart. Derived values say which
          rule made them and how well it tests.
        </Feature>
        <Feature title="Open data, no scraping">
          Built from CC0 dumps. No marketplace prices, no photos kept. You can also run the whole thing yourself.
        </Feature>
      </section>

      <section id="pricing" className="mx-auto grid max-w-5xl gap-6 px-4 pb-20">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Pricing</h2>
          <p className="text-muted">Free while the catalog grows. Limits apply per key.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {plans.map((p) => (
            <div key={p.name} className="grid gap-3 rounded-xl border border-line bg-surface p-6">
              <div className="flex items-baseline justify-between">
                <h3 className="text-lg font-semibold capitalize">{p.name}</h3>
                <span className="text-sm text-muted">{p.name === "free" ? "$0" : "On request"}</span>
              </div>
              <p className="text-sm text-muted">{p.description}</p>
              <ul className="grid gap-1 text-sm">
                <li><span className="font-medium tabular-nums">{p.per_minute.toLocaleString()}</span> requests per minute</li>
                <li><span className="font-medium tabular-nums">{p.per_day.toLocaleString()}</span> requests per day</li>
              </ul>
              {p.name === "free" ? (
                <Link href="/login?next=/dashboard" className="btn-primary justify-self-start">Get a key</Link>
              ) : (
                <p className="text-sm text-muted">Sign up, then get in touch about the partner plan.</p>
              )}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function Feature({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid content-start gap-2">
      <h3 className="font-semibold">{title}</h3>
      <p className="text-sm leading-relaxed text-muted">{children}</p>
    </div>
  );
}
