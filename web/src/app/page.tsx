import { Examples } from "@/components/examples";
import { GetStarted } from "@/components/get-started";
import { Reveal } from "@/components/reveal";
import { Stats } from "@/components/stats";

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
    <div className="mx-auto grid w-full max-w-6xl gap-20 px-5 pb-24 pt-16 sm:gap-28 sm:px-8 sm:pt-28">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />

      <section className="grid justify-items-center gap-6 text-center">
        <p aria-hidden="true" className="font-pixel text-6xl leading-none text-ink sm:text-8xl lg:text-9xl">open vinyl</p>
        <h1 className="text-xl font-normal text-ink sm:text-2xl">the free vinyl record api.</h1>
        <p className="max-w-xl text-base leading-relaxed text-muted sm:text-lg">
          look up any record by barcode, catalog number or artist. 8.1 million pressings.
        </p>
      </section>

      <section className="mx-auto grid w-full max-w-3xl">
        <GetStarted />
      </section>

      <section>
        <Examples />
      </section>

      <section aria-label="The catalog in numbers" className="py-16">
        <Stats />
      </section>

      <Reveal className="card mx-auto grid w-full max-w-4xl justify-items-center gap-8 bg-surface/80 p-6 text-center backdrop-blur sm:p-10">
        <div className="grid justify-items-center gap-2">
          <h2 className="font-pixel text-3xl text-ink sm:text-5xl">check out the documentation</h2>
          <p className="text-base text-muted sm:text-lg">every endpoint, the cli, connecting agents, and how the catalog is built.</p>
        </div>
        <div className="grid w-full gap-3 text-left sm:grid-cols-2">
          {[
            ["quickstart", "your first lookup in one line", "/quickstart"],
            ["identify a record", "barcode → album → exact pressing", "/guides/identify-a-record"],
            ["connect an agent", "the mcp server and its tools", "/guides/agents"],
            ["api reference", "every endpoint and field", "/api-reference/introduction"],
          ].map(([title, line, path]) => (
            <a key={path} href={`${DOCS}${path}`}
               className="group grid gap-1 rounded-md border border-line px-4 py-3.5 transition hover:border-faint sm:px-5 sm:py-4">
              <span className="font-mono text-sm text-ink sm:text-base">{title} <span className="text-faint transition group-hover:text-ink">→</span></span>
              <span className="text-sm text-muted sm:text-[0.9375rem]">{line}</span>
            </a>
          ))}
        </div>
        <a href={DOCS} className="arrow-link text-base">--&gt; open the docs &lt;--</a>
      </Reveal>
    </div>
  );
}
