import { Examples } from "@/components/examples";
import { OneLiner } from "@/components/one-liner";

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";

// Structured data so search engines know this is a free web API.
const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebAPI",
  name: "Open Vinyl API",
  description:
    "Free vinyl record API. Look up vinyl records by barcode, catalog number, runout or artist across 8.1 million pressings. No sign-up.",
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
          look up any record by barcode, catalog number or artist. 8.1 million pressings. no sign-up, no key.
        </p>
      </section>

      <section className="grid gap-4">
        <h2 className="font-mono text-[13px] text-muted">what comes back, and what you can make with it</h2>
        <Examples />
      </section>

      <section className="grid gap-8">
        <OneLiner label="install the cli" command="curl -fsSL https://openvinyl.dev/install.sh | sh"
                  then="then: ov barcode 093624952176" />
        <OneLiner label="add to claude code" command="claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp"
                  then='then ask: "what album is barcode 093624952176?"' />
      </section>

      <a href={DOCS} className="arrow-link justify-self-center text-base">--&gt; docs &lt;--</a>
    </div>
  );
}
