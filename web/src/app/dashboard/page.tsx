import type { Metadata } from "next";
import { revoke } from "../actions";
import { requireDeveloper } from "@/lib/auth";
import { createKey, getPlans, listKeys, usageByDay } from "@/lib/keys";
import { CopyButton, NewKeyForm, ShownOnce } from "./key-forms";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false } };

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";
const fmt = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "never");

export default async function Dashboard() {
  const dev = await requireDeveloper("/dashboard");
  let keys = await listKeys(dev.id);
  let firstKey: string | null = null;
  if (keys.length === 0) {
    // First visit: create a key so a new developer can make a request straight away.
    firstKey = await createKey(dev.id, "Default key");
    keys = await listKeys(dev.id);
  }
  const [plans, usage] = await Promise.all([getPlans(), usageByDay(dev.id)]);
  const plan = plans.find((p) => p.name === dev.plan)!;
  const today = usage.at(-1)!;
  const total30 = usage.reduce((s, d) => s + d.requests, 0);
  const limited30 = usage.reduce((s, d) => s + d.limited, 0);
  const peak = Math.max(1, ...usage.map((d) => d.requests + d.limited));

  return (
    <div className="mx-auto grid max-w-5xl gap-12 px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-pixel text-4xl text-ink">api keys</h1>
          <p className="text-muted">{dev.email}</p>
        </div>
        <div className="flex items-center gap-3 rounded-lg border border-line bg-surface px-4 py-2 text-sm">
          <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold capitalize text-accent">{plan.name}</span>
          <span className="tabular-nums">{plan.per_minute.toLocaleString()}/min · {plan.per_day.toLocaleString()}/day per key</span>
        </div>
      </div>

      {firstKey && <ShownOnce apiKey={firstKey} title="Your first API key" />}

      <section className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-start">
          <h2 className="pt-2 text-lg font-semibold">Keys</h2>
          <NewKeyForm />
        </div>
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Key</th>
                <th className="px-4 py-2.5 font-medium">Created</th>
                <th className="px-4 py-2.5 font-medium">Last used</th>
                <th className="px-4 py-2.5 text-right font-medium">Requests, 30 days</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id} className={`border-b border-line last:border-0 ${k.revoked_at ? "text-muted" : ""}`}>
                  <td className="px-4 py-3 font-medium">{k.name}</td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{k.prefix}…</td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{fmt(k.created_at)}</td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{fmt(k.last_used_at)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{k.requests_30d.toLocaleString()}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {k.revoked_at ? (
                      <span className="text-xs">Revoked {fmt(k.revoked_at)}</span>
                    ) : (
                      <form action={revoke}>
                        <input type="hidden" name="key_id" value={k.id} />
                        <button className="text-xs text-warn hover:underline">Revoke</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted">
          Keys are shown in full only once. We store a hash, so a lost key can&apos;t be recovered: revoke it and create
          another. A revoked key stops working within 15 seconds.
        </p>
      </section>

      <section className="grid gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Usage, last 30 days</h2>
          <p className="text-sm text-muted tabular-nums">
            {total30.toLocaleString()} requests · {today.requests.toLocaleString()} today
            {limited30 > 0 && <> · <span className="text-warn">{limited30.toLocaleString()} rate-limited</span></>}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="flex h-36 items-end gap-[3px]" role="img" aria-label={`Requests per day for the last 30 days, ${total30} in total`}>
            {usage.map((d) => (
              <div key={d.day} className="group relative flex h-full flex-1 flex-col justify-end" title={`${d.day}: ${d.requests.toLocaleString()} requests${d.limited ? `, ${d.limited} rate-limited` : ""}`}>
                {d.limited > 0 && <div className="rounded-t-[3px] bg-warn/70" style={{ height: `${(d.limited / peak) * 100}%` }} />}
                <div className={`${d.limited ? "" : "rounded-t-[3px]"} bg-accent group-hover:opacity-80`} style={{ height: `${(d.requests / peak) * 100}%`, minHeight: d.requests ? 2 : 0 }} />
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-xs text-muted tabular-nums">
            <span>{usage[0].day}</span>
            <span>peak {peak.toLocaleString()}/day</span>
            <span>today</span>
          </div>
        </div>
      </section>

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Make a request, or connect an agent</h2>
        <div className="relative min-w-0 rounded-xl bg-code text-code-ink">
          <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed"><code>{`curl "https://api.openvinyl.dev/v1/albums?barcode=0%2093624%2095217%206" \\
  -H "Authorization: Bearer YOUR_KEY"

curl "https://api.openvinyl.dev/v1/me" -H "Authorization: Bearer YOUR_KEY"   # your limits and usage

# agents (claude code)
claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp \\
  --header "Authorization: Bearer YOUR_KEY"`}</code></pre>
          <div className="absolute right-3 top-3"><CopyButton text={`curl "https://api.openvinyl.dev/v1/albums?barcode=0%2093624%2095217%206" -H "Authorization: Bearer YOUR_KEY"`} /></div>
        </div>
        <p className="text-sm text-muted">
          Every response has <code className="font-mono text-xs">X-RateLimit-Remaining</code> and{" "}
          <code className="font-mono text-xs">X-RateLimit-Reset</code> headers; a 429 also has{" "}
          <code className="font-mono text-xs">Retry-After</code>. Keep keys on your server, not in a browser or app bundle.{" "}
          <a href={DOCS} className="text-accent underline">Docs</a>
        </p>
      </section>
    </div>
  );
}
