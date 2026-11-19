import Image from "next/image";
import data from "@/data/examples.json";
import { LogoMark } from "./logo";
import { Reveal } from "./reveal";

const VD = "https://vd.openvinyl.dev";

type Album = { id: string; title: string; artist: string | null; cover: string | null };

// Real albums from the captured search example, standing in for a scanned collection.
const SHELF = ((data.search.response as { albums: Album[] }).albums ?? []).slice(0, 6);

const STEPS = [
  "Sign in with a link sent to your email. No password.",
  "Scan the barcode on the back of a sleeve, or type the digits.",
  "Share your collection with friends and see what you both own.",
];

/** Spotlight: apps built on the Open Vinyl API like any other client. */
export function Spotlight() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <VinylDestination />
      <PriceFinder />
    </div>
  );
}

function Steps({ items }: { items: string[] }) {
  return (
    <ol className="grid gap-3 text-[0.9375rem] text-ink">
      {items.map((s, i) => (
        <li key={s} className="flex items-start gap-3">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-white/15 bg-white/[0.05] font-mono text-xs text-muted">{i + 1}</span>
          <span className="pt-0.5">{s}</span>
        </li>
      ))}
    </ol>
  );
}

/** Vinyl Destination: scan records into a collection and compare it with friends. Live. */
function VinylDestination() {
  return (
    <Reveal className="panel grid grid-cols-[minmax(0,1fr)] items-center gap-12 overflow-hidden p-7 sm:p-12 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
      <div className="grid min-w-0 content-start gap-6">
        <div className="grid gap-5">
          <h3>
            <Image src="/vinyl-destination-logo.png" alt="Vinyl Destination" width={1460} height={844}
                   className="h-24 w-auto sm:h-28" />
          </h3>
          <p className="max-w-md text-lg text-muted">Scan your records, keep your collection, and compare it with friends.</p>
        </div>
        <Steps items={STEPS} />
        <a href={VD} target="_blank" rel="noopener" className="btn-primary justify-self-start">
          Open Vinyl Destination <span aria-hidden="true">↗</span>
        </a>
      </div>

      {/* A phone showing a scanned collection, with a scan line sweeping a barcode. */}
      <div aria-hidden="true" className="mx-auto w-full max-w-[17rem]">
        <div className="rounded-[2.2rem] border border-white/10 bg-black p-2.5 shadow-[0_30px_80px_-20px_rgba(255,255,255,0.12)]">
          <div className="grid gap-4 rounded-[1.7rem] border border-white/[0.06] bg-[#0b0b0d] p-4">
            <div className="flex items-center justify-between text-xs text-muted">
              <span className="font-medium text-ink">My shelf</span>
              <span className="font-mono">{SHELF.length} records</span>
            </div>
            <div className="relative grid h-16 place-items-center overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">
              <div className="flex h-9 items-stretch gap-[2px]">
                {"1101001110101100101110010110100111".split("").map((b, i) => (
                  <span key={i} className={b === "1" ? "w-[2px] bg-white/70" : "w-[1px] bg-transparent"} />
                ))}
              </div>
              <span className="scan-line absolute inset-x-3 h-px bg-white shadow-[0_0_12px_2px_rgba(255,255,255,0.6)]" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              {SHELF.map((a) => (
                a.cover
                  // Cover Art Archive thumbnails are linked, not stored.
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img key={a.id} src={a.cover} alt="" loading="lazy" className="aspect-square w-full rounded-md object-cover" />
                  : <div key={a.id} className="grid aspect-square place-items-center rounded-md bg-white/[0.04] text-faint"><LogoMark className="h-1/2 w-1/2" /></div>
              ))}
            </div>
            <div className="flex items-center justify-between rounded-xl border border-white/[0.08] px-3 py-2 text-xs">
              <span className="text-muted">You and a friend both own</span>
              <span className="font-mono text-ink">4</span>
            </div>
          </div>
        </div>
      </div>
    </Reveal>
  );
}

// The pressing from the captured example, shown as the Price Finder would show it.
const PRESSING = data.pressing.response as {
  title: string; artist: string; country: string; released: string;
  album?: { cover: string | null };
};
// Illustrative prices only (the product isn't built yet): a range per condition grade.
const GRADES = [
  { grade: "Near Mint", low: 180, high: 260 },
  { grade: "VG+", low: 90, high: 150 },
  { grade: "VG", low: 45, high: 80 },
  { grade: "Good", low: 15, high: 35 },
];
const TOP = 300;

/** Record Price Finder: what an exact pressing sells for, from sales collectors report. In the works. */
function PriceFinder() {
  return (
    <Reveal className="panel grid grid-cols-[minmax(0,1fr)] items-center gap-12 overflow-hidden p-7 sm:p-12 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      {/* Preview: one pressing, with a price range for each condition grade. */}
      <div aria-hidden="true" className="order-last mx-auto grid w-full max-w-sm gap-5 rounded-2xl border border-white/10 bg-black/40 p-5 md:order-first">
        <div className="flex items-center gap-4">
          {PRESSING.album?.cover
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={PRESSING.album.cover} alt="" loading="lazy" className="h-16 w-16 rounded-md object-cover" />
            : <div className="grid h-16 w-16 place-items-center rounded-md bg-white/[0.04] text-faint"><LogoMark className="h-1/2 w-1/2" /></div>}
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">{PRESSING.title}</p>
            <p className="truncate text-sm text-muted">{PRESSING.artist}</p>
            <p className="mt-0.5 truncate font-mono text-xs text-faint">
              {[PRESSING.country, PRESSING.released?.slice(0, 4)].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
        <div className="grid gap-3">
          {GRADES.map((g) => (
            <div key={g.grade} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-3 text-sm">
              <span className="text-muted">{g.grade}</span>
              <div className="relative h-2 rounded-full bg-white/[0.06]">
                <span className="absolute inset-y-0 rounded-full bg-gradient-to-r from-white/40 to-white"
                      style={{ left: `${(g.low / TOP) * 100}%`, width: `${((g.high - g.low) / TOP) * 100}%` }} />
              </div>
              <span className="font-mono text-xs text-ink tabular-nums">${g.low}–{g.high}</span>
            </div>
          ))}
        </div>
        <p className="font-mono text-[0.6875rem] uppercase tracking-[0.18em] text-faint">Example prices</p>
      </div>

      <div className="grid min-w-0 content-start gap-6">
        <span className="eyebrow">In the works</span>
        <div className="grid gap-3">
          <h3 className="headline text-4xl sm:text-5xl">Record Price Finder</h3>
          <p className="max-w-md text-lg text-muted">
            What is your copy worth? Prices for the exact pressing you hold, from sales collectors report.
          </p>
        </div>
        <Steps items={[
          "Scan the barcode, or search the album.",
          "Pick your exact pressing and its condition.",
          "See what that pressing has sold for.",
        ]} />
      </div>
    </Reveal>
  );
}

