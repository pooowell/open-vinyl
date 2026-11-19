import type { ReactNode } from "react";
import { Examples } from "@/components/examples";
import { GetStarted } from "@/components/get-started";
import { Reveal } from "@/components/reveal";
import { Spotlight } from "@/components/spotlight";
import { Stats } from "@/components/stats";
import { Diag } from "@/components/diag";
import { RecordDeck } from "@/components/record-deck";

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";

// Structured data so search engines know this is a free web API.
const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebAPI",
  name: "Open Vinyl API",
  description:
    "Free vinyl record API. Look up vinyl records by barcode, catalog number, runout or artist across 8.1 million pressings.",
  url: "https://openvinyl.dev",
  documentation: "https://docs.openvinyl.dev",
  provider: { "@type": "Organization", name: "Open Vinyl", url: "https://openvinyl.dev" },
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
};

const USES = [
  { title: "Collection apps", line: "Scan a barcode and add the exact pressing, with cover and tracklist, to someone's collection.", icon: "M4 6h16M4 12h16M4 18h10" },
  { title: "Record shops", line: "Catalog incoming stock by barcode or catalog number instead of typing it in by hand.", icon: "M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6" },
  { title: "AI agents", line: "Give Claude or any MCP client the whole catalog, so it can identify records and answer questions about them.", icon: "M12 3v3M7 9h10a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3zM9.5 14h.01M14.5 14h.01" },
  { title: "Pressing guides", line: "Show every pressing of an album, filtered by country, year, label and plant.", icon: "M4 5h16l-6 7v6l-4 2v-8z" },
  { title: "Marketplaces", line: "Match listings to the exact pressing, so buyers know which copy they're getting.", icon: "M7 7h10l2 13H5zM9 7a3 3 0 0 1 6 0" },
  { title: "Music data", line: "Seventy years of vinyl across 273 countries, as open data you can use for anything.", icon: "M5 20V10M12 20V4M19 20v-7" },
];

export default function Home() {
  return (
    <div className="relative grid grid-cols-[minmax(0,1fr)] overflow-x-clip pb-24 lg:pr-[min(28vw,30rem)]">
      <RecordDeck />
      <Diag />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />

      <section id="top" className="relative isolate mx-auto grid min-h-[88svh] w-full max-w-6xl grid-cols-[minmax(0,1fr)] place-items-center px-5 pt-[84vw] pb-10 text-center sm:px-8 lg:place-items-start lg:content-center lg:pt-10 lg:pb-0 lg:text-left">
        <div className="grid w-full grid-cols-[minmax(0,1fr)] justify-items-center gap-7 lg:justify-items-start">
          <h1 className="headline text-[3.25rem] sm:text-7xl lg:text-8xl">
            <span className="block">The free vinyl</span>
            <span className="fade-text block pb-2">record API.</span>
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-muted">
            Look up any record by barcode, catalog number or artist. Over REST, from your terminal, or through your agent.
          </p>
          <div className="flex flex-wrap justify-center gap-3 lg:justify-start">
            <a href="#start" className="btn-primary">Get started</a>
            <a href={DOCS} className="btn-ghost">Read the docs</a>
          </div>
        </div>
      </section>

      <Section id="start" title="Get started">
        <GetStarted />
      </Section>

      <Section id="examples" story eyebrow="A closer look" title="Request in." muted="Records out."
               line="Find the album, identify your copy, open the pressing. Real responses from the API.">
        <Examples />
      </Section>

      <Section id="catalog" eyebrow="The catalog" title="Every pressing," muted="counted."
               line="Built from Discogs, MusicBrainz and Wikidata. All of it CC0, yours to use for anything.">
        <Stats />
      </Section>

      <Section id="uses" eyebrow="Use cases" title="What you can build" muted="with it." line="One API for the records people actually hold.">
        <Reveal className="grid gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.08] sm:grid-cols-2 lg:grid-cols-3">
          {USES.map((u) => (
            <div key={u.title} className="grid content-start gap-3 bg-bg p-7">
              <span className="flex items-center gap-3 text-ink">
                <span className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[0.04]">
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6"
                       strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={u.icon} /></svg>
                </span>
                <span className="font-medium">{u.title}</span>
              </span>
              <p className="text-[0.9375rem] leading-relaxed text-muted">{u.line}</p>
            </div>
          ))}
        </Reveal>
      </Section>

      <Section id="spotlight" eyebrow="Spotlight" title="Built with" muted="Open Vinyl."
               line="Apps on the same free API you use: one live, one in the works.">
        <Spotlight />
      </Section>

      <Section id="docs" eyebrow="Documentation" title="Check out" muted="the docs."
               line="Every endpoint, the CLI, connecting agents, and how the catalog is built.">
        <Reveal className="grid justify-items-center gap-10">
          <div className="grid w-full gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.08] sm:grid-cols-2">
            {[
              ["Quickstart", "Your first lookup in one line", "/quickstart"],
              ["Identify a record", "Barcode → album → exact pressing", "/guides/identify-a-record"],
              ["Connect an agent", "The MCP server and its tools", "/guides/agents"],
              ["API reference", "Every endpoint and field", "/api-reference/introduction"],
            ].map(([title, line, path]) => (
              <a key={path} href={`${DOCS}${path}`} className="group grid content-start gap-2 bg-bg p-7 transition hover:bg-[#0c0c0e]">
                <span className="font-medium text-ink">{title} <span className="text-faint transition group-hover:text-ink">→</span></span>
                <span className="text-[0.9375rem] text-muted">{line}</span>
              </a>
            ))}
          </div>
          <a href={DOCS} className="btn-primary">Open the docs</a>
        </Reveal>
      </Section>
    </div>
  );
}

/** A section as one scene: at least a screen tall, its content centred, so the page reads as a scroll
 *  story. `story` sections (the examples) give their heading a scene of its own and let the steps,
 *  which are scenes themselves, follow. */
function Section({ id, eyebrow, title, muted, line, story, children }: {
  id?: string; eyebrow?: string; title: string; muted?: string; line?: string; story?: boolean; children: ReactNode;
}) {
  return (
    <section id={id} className={`mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)] gap-10 px-5 sm:px-8 ${
      story ? "" : "min-h-[calc(100svh-3.5rem)] content-center py-16"}`}>
      <Reveal className={`grid grid-cols-[minmax(0,1fr)] justify-items-center gap-4 text-center ${story ? "min-h-[60svh] content-center" : ""}`}>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h2 className="headline text-4xl sm:text-6xl">
          {title}{muted && <> <span className="text-faint">{muted}</span></>}
        </h2>
        {line && <p className="max-w-xl text-lg text-muted">{line}</p>}
      </Reveal>
      {children}
    </section>
  );
}
