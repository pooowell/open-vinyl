import Link from "next/link";
import { CodeTabs, CopyLine } from "@/components/code-tabs";
import { ConnectAgent } from "@/components/connect-agent";

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";

const SNIPPETS = [
  {
    label: "curl",
    code: `curl "https://api.openvinyl.dev/v1/albums?barcode=093624952176" \\
  -H "Authorization: Bearer $OPEN_VINYL_KEY"`,
  },
  {
    label: "cli",
    code: `curl -fsSL https://openvinyl.dev/install.sh | sh
ov login $OPEN_VINYL_KEY
ov barcode 093624952176`,
  },
  {
    label: "typescript",
    code: `const res = await fetch(
  "https://api.openvinyl.dev/v1/albums?barcode=093624952176",
  { headers: { Authorization: \`Bearer \${process.env.OPEN_VINYL_KEY}\` } },
);
const { albums } = await res.json();`,
  },
  {
    label: "python",
    code: `import os, httpx

r = httpx.get(
    "https://api.openvinyl.dev/v1/albums",
    params={"barcode": "093624952176"},
    headers={"Authorization": f"Bearer {os.environ['OPEN_VINYL_KEY']}"},
)`,
  },
];

const RESPONSE = `{
  "match": "one_album",
  "albums": [{
    "id": "m114267",
    "artist": "The Flaming Lips",
    "title": "Yoshimi Battles The Pink Robots",
    "year": 2002,
    "pressings": { "matched": 5, "items": [ … ] }
  }]
}`;

// Structured data so search engines know this is a free web API.
const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebAPI",
  name: "Open Vinyl API",
  description:
    "Free vinyl record API. Look up vinyl records by barcode, catalog number, runout or artist and title across 8.1 million pressings.",
  url: "https://openvinyl.dev",
  documentation: "https://docs.openvinyl.dev",
  provider: { "@type": "Organization", name: "Open Vinyl", url: "https://openvinyl.dev" },
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
};

export default function Home() {
  return (
    <div className="mx-auto max-w-5xl px-4">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />

      <section className="grid justify-items-center gap-6 pb-14 pt-20 text-center sm:pt-28">
        <p aria-hidden="true" className="font-pixel text-5xl leading-none tracking-tight text-ink sm:text-7xl">
          open vinyl
        </p>
        <h1 className="max-w-md text-[15px] font-normal text-muted">
          free vinyl record api. look up any record by barcode, catalog number or artist.
        </h1>
        <Link href="/login?next=/dashboard" className="arrow-link">--&gt; get an api key &lt;--</Link>
      </section>

      <section aria-label="Endpoints" className="grid gap-3 sm:grid-cols-3">
        {[
          ["rest api", "https://api.openvinyl.dev/v1"],
          ["mcp server", "https://api.openvinyl.dev/mcp"],
          ["cli", "curl -fsSL https://openvinyl.dev/install.sh | sh"],
        ].map(([label, text]) => (
          <div key={label} className="card grid gap-2 px-4 py-3">
            <span className="eyebrow">{label}</span>
            <CopyLine text={text} />
          </div>
        ))}
      </section>

      <section className="grid gap-4 py-16">
        <h2 className="eyebrow">vinyl barcode lookup</h2>
        <CodeTabs snippets={SNIPPETS} response={RESPONSE} />
      </section>

      <section id="agents" className="grid gap-4 border-t border-line py-16">
        <h2 className="eyebrow">connect your agent</h2>
        <ConnectAgent />
        <a href={`${DOCS}/guides/agents`} className="font-mono text-xs text-faint hover:text-ink">--&gt; mcp docs</a>
      </section>
    </div>
  );
}
