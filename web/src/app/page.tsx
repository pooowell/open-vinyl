import type { ReactNode } from "react";
import { Examples } from "@/components/examples";
import { ExternalIcon } from "@/components/external-icon";
import { GetStarted } from "@/components/get-started";
import { Wordmark } from "@/components/logo";
import { Spotlight } from "@/components/spotlight";
import { Stats } from "@/components/stats";

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";

const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebAPI",
  name: "Open Vinyl API",
  description:
    "Free vinyl record API. Look up vinyl records by barcode, catalog number, runout, ISRC, or artist across 8.1 million pressings.",
  url: "https://openvinyl.dev",
  documentation: "https://docs.openvinyl.dev",
  provider: { "@type": "Organization", name: "Tiny Portal LLC", url: "https://tinyportal.studio" },
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
};

const USES = [
  {
    title: "Collection apps",
    line: "Scan a barcode and add the exact pressing, with cover and tracklist, to someone's shelf.",
  },
  {
    title: "Record shops",
    line: "Catalog incoming stock by barcode or catalog number instead of typing it by hand.",
  },
  {
    title: "AI agents",
    line: "Give Claude or any MCP client the full catalog so it can identify records and answer pressing questions.",
  },
  {
    title: "Pressing guides",
    line: "Show every pressing of an album, filtered by country, year, label, and pressing plant.",
  },
  {
    title: "Marketplaces",
    line: "Match listings to the exact pressing so buyers know which copy they are getting.",
  },
  {
    title: "Music data",
    line: "Seventy years of vinyl across 273 countries, released under CC0 to use for anything.",
  },
];

export default function Home() {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-24 pb-24 sm:gap-32 sm:pb-32">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />

      {/* Hero: Wordmark only (no icon beside title), calm copy, single Read the docs CTA + cURL/CLI/MCP bar */}
      <section className="mx-auto grid w-full max-w-3xl min-w-0 grid-cols-1 justify-items-center gap-7 px-5 pt-16 text-center sm:px-8 sm:pt-24">
        <Wordmark className="h-16 w-auto max-w-full text-foreground sm:h-24" title="Open Vinyl" />

        <div className="grid min-w-0 gap-3">
          <h1 className="headline text-3xl sm:text-5xl">The open API for vinyl records.</h1>
          <p className="mx-auto max-w-lg text-sm leading-relaxed text-secondary sm:text-base">
            8.1 million pressings by barcode, catalog number, or artist. Free, anonymous, and CC0.
          </p>
        </div>

        <a href={DOCS} className="btn-primary">
          Read the docs <ExternalIcon className="h-3.5 w-3.5" />
        </a>

        <div className="mt-2 w-full min-w-0">
          <GetStarted />
        </div>
      </section>

      {/* Catalog leads first */}
      <Section
        id="catalog"
        eyebrow="The catalog"
        title="Every pressing, counted."
        line="Built from Discogs and MusicBrainz. 643k+ linked Cover Art Archive sleeves. All CC0, yours to use for anything."
      >
        <Stats />
      </Section>

      <Section id="examples" eyebrow="Examples" title="Request in. Records out.">
        <Examples />
      </Section>

      <Section eyebrow="Use cases" title="What you can build with it.">
        <div className="grid min-w-0 gap-4">
          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
            {USES.map((u) => (
              <div key={u.title} className="grid content-start gap-2 bg-surface p-6">
                <h3 className="text-sm font-medium text-foreground sm:text-base">{u.title}</h3>
                <p className="text-sm leading-relaxed text-secondary">{u.line}</p>
              </div>
            ))}
          </div>

          <div className="grid min-w-0 justify-items-start gap-4 rounded-2xl border border-line bg-surface p-6 sm:p-7">
            <div className="grid min-w-0 gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-sm font-medium text-foreground sm:text-base">
                  Need higher limits or building at scale?
                </h3>
                <span className="rounded-full border border-line bg-background px-2.5 py-0.5 font-mono text-[11px] text-secondary">
                  free tier · 30/min · 5,000/day
                </span>
              </div>
              <p className="max-w-2xl text-sm leading-relaxed text-secondary">
                Anonymous access works out of the box. For production apps, higher rate limits, or partnerships, reach
                out with what you&apos;re building.
              </p>
            </div>
            <a
              href="mailto:hello@openvinyl.dev?subject=API%20key%20%2F%20partnership"
              className="btn-ghost"
            >
              hello@openvinyl.dev <span aria-hidden="true" className="text-secondary">→</span>
            </a>
          </div>
        </div>
      </Section>

      <Section id="spotlight" eyebrow="Spotlight" title="Built with Open Vinyl.">
        <Spotlight />
      </Section>
    </div>
  );
}

function Section({
  id,
  eyebrow,
  title,
  line,
  children,
}: {
  id?: string;
  eyebrow?: string;
  title: string;
  line?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="mx-auto grid w-full max-w-5xl min-w-0 scroll-mt-20 grid-cols-[minmax(0,1fr)] gap-8 px-5 sm:px-8"
    >
      <div className="grid grid-cols-1 justify-items-center gap-3 text-center">
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h2 className="headline text-3xl sm:text-4xl">{title}</h2>
        {line && <p className="max-w-xl text-sm leading-relaxed text-secondary sm:text-base">{line}</p>}
      </div>
      {children}
    </section>
  );
}
