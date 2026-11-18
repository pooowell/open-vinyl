import Link from "next/link";
import { CodeTabs, CopyLine } from "@/components/code-tabs";
import { getPlans } from "@/lib/keys";

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";

const SNIPPETS = [
  {
    label: "curl",
    code: `curl "https://api.openvinyl.dev/v1/albums?barcode=093624952176" \\
  -H "Authorization: Bearer $OPEN_VINYL_KEY"`,
  },
  {
    label: "typescript",
    code: `const res = await fetch(
  "https://api.openvinyl.dev/v1/albums?barcode=093624952176",
  { headers: { Authorization: \`Bearer \${process.env.OPEN_VINYL_KEY}\` } },
);
const { match, albums } = await res.json();
console.log(match, albums[0].title);`,
  },
  {
    label: "python",
    code: `import os, httpx

r = httpx.get(
    "https://api.openvinyl.dev/v1/albums",
    params={"barcode": "093624952176"},
    headers={"Authorization": f"Bearer {os.environ['OPEN_VINYL_KEY']}"},
)
print(r.json()["match"], r.json()["albums"][0]["title"])`,
  },
  {
    label: "mcp",
    code: `claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp \\
  --header "Authorization: Bearer $OPEN_VINYL_KEY"

# then ask: "what album is barcode 093624952176?"`,
  },
];

const RESPONSE = `{
  "match": "one_album",
  "albums": [{
    "id": "m114267",
    "artist": "The Flaming Lips",
    "title": "Yoshimi Battles The Pink Robots",
    "year": 2002,
    "pressings": {
      "matched": 5, "of_vinyl_versions": 14, "items": [ … ]
    }
  }]
}`;

const TOOLS = [
  ["lookup_barcode", "barcode → album, with matching pressings"],
  ["search_albums", "artist and title, any order"],
  ["get_album", "one album, its ids and links"],
  ["list_pressings", "filters + facet counts to narrow it down"],
  ["find_pressings_by_code", "catalog number or runout etching"],
  ["get_pressing", "everything about one pressing"],
];

export default async function Home() {
  const plans = await getPlans();
  return (
    <div className="mx-auto max-w-5xl px-4">
      {/* hero */}
      <section className="grid justify-items-center gap-8 pb-16 pt-20 text-center sm:pt-28">
        <h1 className="font-pixel text-5xl leading-none tracking-tight text-ink sm:text-7xl">open vinyl</h1>
        <p className="max-w-md text-[15px] text-muted">
          the open catalog of vinyl records. one api for apps and agents.
        </p>
        <div className="flex flex-col items-center gap-3">
          <Link href="/login?next=/dashboard" className="arrow-link">--&gt; get an api key &lt;--</Link>
          <a href={DOCS} className="font-mono text-xs text-faint hover:text-muted">or read the docs</a>
        </div>
      </section>

      {/* endpoints */}
      <section className="grid gap-3 sm:grid-cols-3">
        {[
          ["rest", "https://api.openvinyl.dev/v1"],
          ["mcp", "https://api.openvinyl.dev/mcp"],
          ["docs", "https://docs.openvinyl.dev"],
        ].map(([label, url]) => (
          <div key={label} className="card grid gap-2 px-4 py-3">
            <span className="eyebrow">{label}</span>
            <CopyLine text={url} />
          </div>
        ))}
      </section>

      {/* code */}
      <section className="grid gap-6 py-20 md:grid-cols-[1fr_1.4fr] md:items-start">
        <div className="grid content-start gap-4">
          <span className="eyebrow">one request</span>
          <h2 className="text-2xl font-medium tracking-tight text-balance">a barcode in, the album out.</h2>
          <p className="text-[15px] leading-relaxed text-muted">
            8.1 million vinyl pressings grouped into 3.9 million albums, from open data. send a barcode, an artist and
            title, a catalog number or a runout etching. lookups return the album first, with the pressings that match
            for apps that care which copy it is.
          </p>
          <dl className="mt-2 grid grid-cols-3 gap-4 border-t border-line pt-5 font-mono">
            {[
              ["8.1m", "pressings"],
              ["99.2%", "barcodes → one album"],
              ["~10ms", "barcode lookup"],
            ].map(([n, l]) => (
              <div key={l}>
                <dt className="text-lg text-ink">{n}</dt>
                <dd className="text-[11px] text-faint">{l}</dd>
              </div>
            ))}
          </dl>
        </div>
        <CodeTabs snippets={SNIPPETS} response={RESPONSE} />
      </section>

      {/* agents */}
      <section id="agents" className="grid gap-6 border-t border-line py-20 md:grid-cols-[1fr_1.4fr]">
        <div className="grid content-start gap-4">
          <span className="eyebrow">built for agents</span>
          <h2 className="text-2xl font-medium tracking-tight text-balance">connect claude, cursor or any mcp client.</h2>
          <p className="text-[15px] leading-relaxed text-muted">
            the mcp server uses your api key and the same limits. it tells the agent how to identify a record (barcode
            first, then narrow with facets), so it asks the right question instead of guessing.
          </p>
          <a href={`${DOCS}/guides/agents`} className="font-mono text-xs text-muted hover:text-ink">--&gt; mcp setup guide</a>
        </div>
        <div className="card divide-y divide-line">
          {TOOLS.map(([name, what]) => (
            <div key={name} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
              <code className="font-mono text-[13px] text-ink">{name}</code>
              <span className="text-[13px] text-faint">{what}</span>
            </div>
          ))}
        </div>
      </section>

      {/* steps */}
      <section className="grid gap-3 border-t border-line py-20 sm:grid-cols-3">
        {[
          ["01", "get a key", "sign in with your email. a free key is waiting on the dashboard."],
          ["02", "make a request", "rest from any language, or add the mcp server to your agent."],
          ["03", "ship", "rate limits come back in every response header. no sdk required."],
        ].map(([n, title, text]) => (
          <div key={n} className="card grid content-start gap-2 p-5">
            <span className="font-pixel text-2xl text-faint">{n}</span>
            <h3 className="font-mono text-sm text-ink">{title}</h3>
            <p className="text-[13px] leading-relaxed text-muted">{text}</p>
          </div>
        ))}
      </section>

      {/* pricing */}
      <section id="pricing" className="grid gap-6 border-t border-line py-20">
        <div className="grid gap-2">
          <span className="eyebrow">pricing</span>
          <h2 className="text-2xl font-medium tracking-tight">free while the catalog grows.</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {plans.map((p) => (
            <div key={p.name} className="card grid content-start gap-4 p-5">
              <div className="flex items-baseline justify-between">
                <span className="font-mono text-sm text-ink">{p.name}</span>
                <span className="font-mono text-xs text-faint">{p.name === "free" ? "$0" : "on request"}</span>
              </div>
              <p className="text-[13px] text-muted">{p.description.toLowerCase()}</p>
              <div className="grid gap-1 font-mono text-[13px]">
                <span><span className="text-ink">{p.per_minute.toLocaleString()}</span> <span className="text-faint">requests / minute</span></span>
                <span><span className="text-ink">{p.per_day.toLocaleString()}</span> <span className="text-faint">requests / day</span></span>
              </div>
              {p.name === "free" ? (
                <Link href="/login?next=/dashboard" className="arrow-link justify-self-start text-[13px]">--&gt; get a key</Link>
              ) : (
                <span className="font-mono text-[13px] text-faint">sign up, then get in touch.</span>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
