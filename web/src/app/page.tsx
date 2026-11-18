import { Examples } from "@/components/examples";
import { GetStarted } from "@/components/get-started";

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

export default function Home() {
  return (
    <div className="mx-auto grid max-w-5xl gap-14 px-4 pb-24 pt-20 sm:pt-28">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />

      <section className="grid justify-items-center gap-5 text-center">
        <p aria-hidden="true" className="font-pixel text-5xl leading-none text-ink sm:text-7xl">open vinyl</p>
        <h1 className="text-lg font-normal text-ink">the free vinyl record api.</h1>
        <p className="max-w-md text-base leading-relaxed text-muted">
          look up any record by barcode, catalog number or artist. 8.1 million pressings.
        </p>
      </section>

      <section className="mx-auto grid w-full max-w-3xl">
        <GetStarted />
      </section>

      <section className="grid gap-4">
        <h2 className="font-mono text-[13px] text-muted">what comes back, and what you can make with it</h2>
        <Examples />
      </section>

      <section className="card mx-auto grid w-full max-w-3xl gap-6 bg-surface/80 p-6 backdrop-blur sm:p-8">
        <div className="grid gap-2">
          <h2 className="font-pixel text-3xl text-ink">check out the documentation</h2>
          <p className="text-base text-muted">every endpoint, the cli, connecting agents, and how the catalog is built.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ["quickstart", "your first lookup in one line", "/quickstart"],
            ["identify a record", "barcode → album → exact pressing", "/guides/identify-a-record"],
            ["connect an agent", "the mcp server and its tools", "/guides/agents"],
            ["api reference", "every endpoint and field", "/api-reference/introduction"],
          ].map(([title, line, path]) => (
            <a key={path} href={`${DOCS}${path}`}
               className="group grid gap-1 rounded-md border border-line px-4 py-3 transition hover:border-faint">
              <span className="font-mono text-sm text-ink">{title} <span className="text-faint transition group-hover:text-ink">→</span></span>
              <span className="text-[13px] text-muted">{line}</span>
            </a>
          ))}
        </div>
        <a href={DOCS} className="arrow-link justify-self-start">--&gt; open the docs &lt;--</a>
      </section>
    </div>
  );
}
