import type { ReactNode } from "react";
import { Examples } from "@/components/examples";
import { OneLiner } from "@/components/one-liner";
import { Reveal } from "@/components/reveal";
import { Stats } from "@/components/stats";
import { VinylBackground } from "@/components/vinyl-background";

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
    <div className="grid grid-cols-[minmax(0,1fr)] gap-32 pb-24 sm:gap-40">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />

      <section className="relative isolate grid min-h-[88svh] grid-cols-[minmax(0,1fr)] place-items-center px-5 pt-10 text-center sm:px-8">
        <VinylBackground />
        <div className="grid w-full grid-cols-[minmax(0,1fr)] justify-items-center gap-7">
          <span className="pill">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white shadow-[0_0_8px_white]" />
            8.1M vinyl pressings indexed
          </span>
          <h1 className="headline text-[3.25rem] sm:text-7xl lg:text-8xl">
            <span className="block">The free vinyl</span>
            <span className="fade-text block pb-2">record API.</span>
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-muted">
            Look up any record by barcode, catalog number or artist. Over REST, from your terminal, or through your agent.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <a href="#start" className="btn-primary">Get started</a>
            <a href={DOCS} className="btn-ghost">Read the docs</a>
          </div>
        </div>
      </section>

      <Section id="start" eyebrow="One catalog" title="Two ways in." line="Same catalog, same live data. From your terminal, or through your agent.">
        <Reveal className="panel grid overflow-hidden md:grid-cols-2">
          <Way tag="For humans" title="The CLI" line="Look up records from your terminal. Install it in one line."
               command="curl -fsSL https://openvinyl.dev/install.sh | sh"
               points={["Barcode, artist and title, or catalog number", "JSON out, ready to pipe into anything", "Needs only curl"]}
               href={`${DOCS}/guides/cli`} cta="CLI guide" />
          <Way tag="For agents" title="The MCP server" line="Give Claude or any MCP client the whole catalog."
               command="claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp"
               points={["Six tools, from barcode to tracklist", "Claude Code, Claude Desktop, Cursor and more", "Introduces itself, then asks what you're holding"]}
               href={`${DOCS}/guides/agents`} cta="Agent guide" />
        </Reveal>
      </Section>

      <Section id="examples" eyebrow="A closer look" title="Request in." muted="Records out."
               line="Three live calls to the real API. Press send and watch what comes back.">
        <Examples />
      </Section>

      <Section id="catalog" eyebrow="The catalog" title="Every pressing," muted="counted."
               line="Built from Discogs, MusicBrainz and Wikidata. All of it CC0, yours to use for anything.">
        <Stats />
      </Section>

      <Section eyebrow="Use cases" title="What you can build" muted="with it." line="One API for the records people actually hold.">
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

      <section className="px-5 sm:px-8">
        <Reveal className="panel relative mx-auto grid w-full max-w-4xl justify-items-center gap-8 overflow-hidden p-8 text-center sm:p-14">
          <div aria-hidden="true" className="pointer-events-none absolute -top-40 left-1/2 h-80 w-[36rem] -translate-x-1/2 rounded-full bg-white/[0.07] blur-3xl" />
          <div className="grid justify-items-center gap-3">
            <h2 className="headline text-4xl sm:text-6xl">Check out the docs.</h2>
            <p className="max-w-lg text-lg text-muted">Every endpoint, the CLI, connecting agents, and how the catalog is built.</p>
          </div>
          <div className="grid w-full gap-3 text-left sm:grid-cols-2">
            {[
              ["Quickstart", "Your first lookup in one line", "/quickstart"],
              ["Identify a record", "Barcode → album → exact pressing", "/guides/identify-a-record"],
              ["Connect an agent", "The MCP server and its tools", "/guides/agents"],
              ["API reference", "Every endpoint and field", "/api-reference/introduction"],
            ].map(([title, line, path]) => (
              <a key={path} href={`${DOCS}${path}`}
                 className="group grid gap-1 rounded-xl border border-white/[0.08] bg-white/[0.02] px-5 py-4 transition hover:border-white/20 hover:bg-white/[0.04]">
                <span className="font-medium text-ink">{title} <span className="text-faint transition group-hover:text-ink">→</span></span>
                <span className="text-sm text-muted">{line}</span>
              </a>
            ))}
          </div>
          <a href={DOCS} className="btn-primary">Open the docs</a>
        </Reveal>
      </section>
    </div>
  );
}

function Section({ id, eyebrow, title, muted, line, children }: {
  id?: string; eyebrow: string; title: string; muted?: string; line: string; children: ReactNode;
}) {
  return (
    <section id={id} className="mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)] scroll-mt-24 gap-12 px-5 sm:px-8">
      <Reveal className="grid grid-cols-[minmax(0,1fr)] justify-items-center gap-4 text-center">
        <span className="eyebrow">{eyebrow}</span>
        <h2 className="headline text-4xl sm:text-6xl">
          {title}{muted && <> <span className="text-faint">{muted}</span></>}
        </h2>
        <p className="max-w-xl text-lg text-muted">{line}</p>
      </Reveal>
      {children}
    </section>
  );
}

function Way({ tag, title, line, command, points, href, cta }: {
  tag: string; title: string; line: string; command: string; points: string[]; href: string; cta: string;
}) {
  return (
    <div className="grid content-start gap-6 border-white/[0.08] p-7 sm:p-10 md:[&:nth-child(2)]:border-l max-md:[&:nth-child(2)]:border-t">
      <span className="pill justify-self-start"><span className="h-1.5 w-1.5 rounded-full bg-white/70" />{tag}</span>
      <div className="grid gap-2">
        <h3 className="headline text-4xl sm:text-5xl">{title}</h3>
        <p className="text-muted">{line}</p>
      </div>
      <OneLiner command={command} />
      <ul className="grid gap-2.5 text-[0.9375rem] text-ink">
        {points.map((p) => (
          <li key={p} className="flex items-center gap-3">
            <span className="grid h-4 w-4 shrink-0 place-items-center rounded border border-white/15 bg-white/[0.05]">
              <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M2.5 6.2l2.2 2.2 4.8-5" /></svg>
            </span>
            {p}
          </li>
        ))}
      </ul>
      <a href={href} className="btn-ghost justify-self-start">{cta}</a>
    </div>
  );
}
