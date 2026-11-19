"use client";

/* openvinyl.dev v2: a scroll-craft build. Grammar: live surface. The page behaves like the product:
   every panel computes from real API responses captured into src/data. Signature move: the tonearm,
   a record at the screen edge whose bands are the sections, with a stylus that tracks the scroll and
   comes to rest in the run-out groove, where the one real input lives. Brief and score:
   scrollcraft/builds/open-vinyl/BRIEF.md. The engine (./engine) is copied in unedited. */

import Image from "next/image";
import Link from "next/link";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import examples from "@/data/examples.json";
import v2 from "@/data/v2.json";
import "./engine/scrollcraft.css";
import "./v2.css";

const API = process.env.NEXT_PUBLIC_API_URL ?? "https://api.openvinyl.dev";
const DOCS = "https://docs.openvinyl.dev";

type Album = { id: string; title: string; artist: string | null; year: number | null; cover: string | null };
type Pressing = { id: number; country: string | null; year: number | null; label: { name: string; catno: string | null }[] };

const BARCODE = examples.barcode.response.albums[0] as unknown as Album & { pressings: { matched: number; of_vinyl_versions: number; items: Pressing[] } };
const ALBUM = v2.album as unknown as Album & { vinyl_versions: number };
const PRESSING = v2.pressing.response as unknown as {
  id: number; title: string; artist: string; country: string; released: string;
  manufacturing: { role: string; name: string }[];
  tracklist: { position: string; title: string; duration: string | null }[];
  album?: { cover: string | null };
};
const RUNOUT_TOP = v2.runout.top as { id: number; score: number };

// The narrowing, all real counts from the API: each step adds one filter.
const STAGES = [
  ...v2.funnel.map((f) => ({ label: f.label, total: f.total, request: f.request })),
  { label: "Run-out etching SMAS-1-11163 F2", total: 1, request: v2.runout.request },
];

// The sections, in order. Each is one band on the record, outer to inner.
const TRACKS = [
  { id: "barcode", name: "Barcode" },
  { id: "narrow", name: "Narrow" },
  { id: "copy", name: "The copy" },
  { id: "catalog", name: "Catalog" },
  { id: "agents", name: "Agents" },
  { id: "clients", name: "Built on it" },
  { id: "runout", name: "Run-out" },
] as const;

const TOOLS = [
  { name: "lookup_barcode", args: "barcode", does: "The album for a barcode, with the pressings that carry it.", rest: "GET /v1/albums?barcode=" },
  { name: "search_albums", args: "query, limit", does: "Albums by artist and title, in any order.", rest: "GET /v1/albums?q=" },
  { name: "get_album", args: "album_id", does: "One album: cover, year, genres, links to other catalogs.", rest: "GET /v1/albums/{id}" },
  { name: "list_pressings", args: "album_id, country, year, label, format", does: "An album's pressings, filtered, with counts to decide what to ask next.", rest: "GET /v1/albums/{id}/pressings" },
  { name: "find_pressings_by_code", args: "catno, runout, barcode", does: "Codes read off a record, matched to candidate pressings.", rest: "GET /v1/search" },
  { name: "get_pressing", args: "release_id", does: "Everything about one pressing, including the tracklist.", rest: "GET /v1/pressings/{id}" },
];

const DECADES: [string, number][] = [
  ["1950s", 301412], ["1960s", 1008960], ["1970s", 1487906], ["1980s", 1408698],
  ["1990s", 658838], ["2000s", 534683], ["2010s", 667779], ["2020s", 635359],
];

export function V2() {
  const root = useRef<HTMLDivElement>(null);
  const narrow = useRef<HTMLElement>(null);
  const [stage, setStage] = useState(0);
  const [active, setActive] = useState(0);

  // Mount the scroll-craft engine (client only: it reads window on load), and tear it down on leave.
  useEffect(() => {
    let api: { destroy?: () => void } | undefined;
    let cancelled = false;
    import("./engine/scrollcraft.js").then(() => {
      const sc = (window as unknown as { ScrollCraft?: { mount: (el: Element) => { destroy?: () => void } } }).ScrollCraft;
      if (!cancelled && sc && root.current) api = sc.mount(root.current);
    });
    return () => { cancelled = true; api?.destroy?.(); };
  }, []);

  // The narrowing reads the pinned act's progress (--sc-p, published by the engine) each frame.
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const p = parseFloat(narrow.current?.style.getPropertyValue("--sc-p") || "0");
      // Six steps across the first 88% of the act; the last 12% holds on the one lit mark (authored silence).
      setStage(Math.min(STAGES.length - 1, Math.floor((p / 0.88) * STAGES.length)));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const request = [
    `GET /v1/albums?barcode=093624952176`,
    STAGES[stage].request,
    v2.pressing.request,
    "8,095,349 pressings · 3,926,181 albums · CC0",
    "POST /mcp · tools/list",
    "2 clients",
    "GET /v1/albums?barcode=",
  ][active];

  return (
    <div ref={root} className="ov">
      <header className="ov-chrome">
        <Link href="/" className="ov-chrome__brand"><Mark /> open vinyl</Link>
        <p className="ov-chrome__req" aria-live="off">
          <span className="ov-chrome__track">{TRACKS[active].name}</span>
          <code>{request}</code>
          {active <= 2 && <span className="ov-ok">200</span>}
        </p>
        <a href={DOCS} className="ov-chrome__link">Docs</a>
      </header>

      <Tonearm onActive={setActive} />

      <main className="ov-main">
        {/* 1. Barcode: the surface already in a state. Three planes at different rates. */}
        <section id="barcode" data-sc-act="flow" className="ov-act ov-hero">
          <div className="ov-hero__copy">
            <h1>The free vinyl record API.</h1>
            <p>Send a barcode. Get the album, and every pressing it could be.</p>
          </div>
          <div className="ov-hero__surface">
            <div className="ov-panel ov-req" data-sc-parallax="0">
              <span className="ov-label">Barcode</span>
              <p className="ov-req__value">0 93624 95217 6</p>
              <code className="ov-code"><b>GET</b> /v1/albums?barcode=093624952176</code>
            </div>
            <div className="ov-panel ov-res" data-sc-parallax="-0.06">
              <div className="ov-res__head">
                <span className="ov-label">Response</span>
                <span className="ov-ok">200 · one_album</span>
              </div>
              <div className="ov-album">
                <Cover src={BARCODE.cover} className="ov-album__cover" />
                <div>
                  <p className="ov-album__title">{BARCODE.title}</p>
                  <p className="ov-soft">{BARCODE.artist} · {BARCODE.year}</p>
                </div>
              </div>
              <p className="ov-label">{BARCODE.pressings.matched} of {BARCODE.pressings.of_vinyl_versions} pressings carry this barcode</p>
              <ul className="ov-rows">
                {BARCODE.pressings.items.map((p) => (
                  <li key={p.id}><span>{[p.country, p.year ?? "undated"].join(" ")}</span><span className="ov-soft">{p.label[0]?.name}</span></li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* 2. Narrow (the peak): the frame holds while real filters land, 674 marks down to one. */}
        <section id="narrow" ref={narrow} data-sc-act="pin" data-sc-span="3.4" className="ov-act">
          <div data-sc-stage className="ov-narrow">
            <div className="ov-narrow__side">
              <div className="ov-album">
                <Cover src={ALBUM.cover} className="ov-album__cover" />
                <div>
                  <p className="ov-album__title">{ALBUM.title}</p>
                  <p className="ov-soft">{ALBUM.artist}</p>
                </div>
              </div>
              <ol className="ov-filters">
                {STAGES.map((s, i) => (
                  <li key={s.label} data-state={i < stage ? "done" : i === stage ? "now" : "next"}>
                    <span>{s.label}</span>
                    <span className="ov-nums">{s.total.toLocaleString("en-US")}</span>
                  </li>
                ))}
              </ol>
              <code className="ov-code ov-code--wrap">{STAGES[stage].request}</code>
            </div>
            <div className="ov-narrow__field">
              <p className="ov-count">
                <span className="ov-nums">{STAGES[stage].total.toLocaleString("en-US")}</span>
                <span className="ov-soft">{stage === STAGES.length - 1 ? `pressing: release ${RUNOUT_TOP.id}` : "pressings match"}</span>
              </p>
              <Marks lit={STAGES[stage].total} />
            </div>
          </div>
        </section>

        {/* 3. The copy: a wipe turns the one mark into one record. */}
        <section id="copy" data-sc-act="flow" className="ov-act ov-copy">
          <p className="ov-copy__intro">Everything about one copy.</p>
          <figure data-sc-reveal="up" data-sc-reveal-at="0.12 0.42" className="ov-panel ov-record">
            <Cover src={PRESSING.album?.cover ?? null} className="ov-record__cover" />
            <div className="ov-record__body">
              <div>
                <p className="ov-album__title">{PRESSING.title}</p>
                <p className="ov-soft">{PRESSING.artist} · {PRESSING.country} · {PRESSING.released}</p>
              </div>
              <dl className="ov-facts">
                {PRESSING.manufacturing.filter((m) => ["Pressed By", "Lacquer Cut At", "Mastered By [Vinyl]"].includes(m.role)).map((m) => (
                  <div key={m.role}><dt>{m.role.replace(" [Vinyl]", "").replace(" By", " by").replace(" At", " at")}</dt><dd>{m.name}</dd></div>
                ))}
              </dl>
              <ol className="ov-tracks">
                {PRESSING.tracklist.map((t) => (
                  <li key={t.position}><span className="ov-soft">{t.position}</span><span>{t.title}</span><span className="ov-soft ov-nums">{t.duration}</span></li>
                ))}
              </ol>
            </div>
          </figure>
        </section>

        {/* 4. Catalog: real totals that land on entry, beside a dense decade table. */}
        <section id="catalog" className="ov-act ov-catalog">
          <div className="ov-totals">
            <h2>The catalog behind every call.</h2>
            <dl>
              <div><dt>Vinyl pressings</dt><dd className="ov-nums" data-sc-count="0 8,095,349">8,095,349</dd></div>
              <div><dt>Albums</dt><dd className="ov-nums" data-sc-count="0 3,926,181">3,926,181</dd></div>
              <div><dt>Tracks</dt><dd className="ov-nums" data-sc-count="0 54,990,473">54,990,473</dd></div>
              <div><dt>Countries</dt><dd className="ov-nums" data-sc-count="0 273">273</dd></div>
            </dl>
            <p className="ov-soft">From Discogs, MusicBrainz and Wikidata. All CC0: use it for anything.</p>
          </div>
          <table className="ov-decades">
            <caption className="ov-label">Pressings by decade</caption>
            <tbody>
              {DECADES.map(([d, n]) => (
                <tr key={d}>
                  <th scope="row">{d}</th>
                  <td><span className="ov-bar" style={{ "--w": n / 1487906 } as React.CSSProperties} /></td>
                  <td className="ov-nums">{n.toLocaleString("en-US")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* 5. Agents: the same calls as six MCP tools, travelling sideways. */}
        <section id="agents" data-sc-act="pan" data-sc-span="2.2" className="ov-act">
          <div data-sc-stage className="ov-agents">
            <div className="ov-agents__head">
              <h2>Six tools for agents.</h2>
              <code className="ov-code">claude mcp add --transport http open-vinyl https://api.openvinyl.dev/mcp</code>
            </div>
            <div data-sc-pan="0.15" className="ov-rail">
              {TOOLS.map((t) => (
                <article key={t.name} className="ov-panel ov-tool">
                  <code className="ov-tool__name">{t.name}<span className="ov-soft">({t.args})</span></code>
                  <p>{t.does}</p>
                  <code className="ov-soft ov-tool__rest">{t.rest}</code>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 6. Built on it: the apps, listed the way a console lists its clients. */}
        <section id="clients" className="ov-act ov-clients">
          <h2>Clients</h2>
          <ul className="ov-clientlist" data-sc-in data-sc-stagger="70">
            <li>
              <Image src="/vinyl-destination-logo.png" alt="Vinyl Destination" width={1460} height={844} className="ov-client__logo" />
              <p>Scan records into a collection, and compare it with friends.</p>
              <span className="ov-status ov-status--live">live</span>
              <a href="https://vd.openvinyl.dev" target="_blank" rel="noopener">vd.openvinyl.dev ↗</a>
            </li>
            <li>
              <p className="ov-client__name">Record Price Finder</p>
              <p>What an exact pressing sells for, from sales collectors report.</p>
              <span className="ov-status">in development</span>
              <span className="ov-soft">not yet</span>
            </li>
            <li>
              <p className="ov-client__name">Your app</p>
              <p>Start with one request, from the docs.</p>
              <span className="ov-status">ready</span>
              <a href={`${DOCS}/quickstart`}>Quickstart ↗</a>
            </li>
          </ul>
        </section>

        {/* 7. Run-out: the needle at rest, and the page's one real input. */}
        <section id="runout" className="ov-act ov-runout">
          <h2>Look up your record.</h2>
          <Lookup />
          <p className="ov-runout__links">
            <a href={DOCS}>Docs</a>
            <code className="ov-soft">curl -fsSL https://openvinyl.dev/install.sh | sh</code>
            <Link href="/terms">Terms</Link>
          </p>
        </section>
      </main>
    </div>
  );
}

/** 674 marks, one per pressing. A deterministic shuffle gives each a rank; a mark is lit while its rank is
 *  under the current count, so each filter's survivors are a subset of the last. Opacity only, in CSS. */
const Marks = memo(function Marks({ lit }: { lit: number }) {
  const ranks = useMemo(() => {
    const r = Array.from({ length: ALBUM.vinyl_versions }, (_, i) => i);
    let seed = 7;
    for (let i = r.length - 1; i > 0; i--) {
      seed = (seed * 16807) % 2147483647;
      const j = seed % (i + 1);
      [r[i], r[j]] = [r[j], r[i]];
    }
    return r;
  }, []);
  return (
    <div className="ov-marks" style={{ "--lit": lit } as React.CSSProperties} data-final={lit === 1 || undefined} aria-hidden="true">
      {ranks.map((rank, i) => <i key={i} style={{ "--r": rank } as React.CSSProperties} data-one={rank === 0 || undefined} />)}
    </div>
  );
});

/** The signature move. A record at the screen edge, one band per section, outer to inner. The stylus
 *  tracks the scroll; the platter turns only while the page moves; each band is a link (needle drop). */
function Tonearm({ onActive }: { onActive: (i: number) => void }) {
  const arm = useRef<SVGGElement>(null);
  const disc = useRef<SVGGElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  // Geometry, in the SVG's own units: platter centre C, radius 290; arm pivot P, arm length L.
  const C = { x: 420, y: 330 }, P = { x: 560, y: 40 }, L = 330;
  const OUTER = 288, INNER = 96, band = (OUTER - INNER) / TRACKS.length;

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const d = Math.hypot(C.x - P.x, C.y - P.y);
    const base = (Math.atan2(C.y - P.y, C.x - P.x) * 180) / Math.PI;
    let frame = 0, spin = 0, lastY = window.scrollY, last = -1;
    const tick = () => {
      // Which section is under the middle of the screen, and how far through it.
      const mid = window.scrollY + window.innerHeight / 2;
      let i = 0, t = 0;
      TRACKS.forEach((tr, k) => {
        const el = document.getElementById(tr.id);
        if (!el) return;
        const top = el.getBoundingClientRect().top + window.scrollY;
        if (mid >= top) { i = k; t = Math.min(1, (mid - top) / Math.max(1, el.offsetHeight)); }
      });
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) { i = TRACKS.length - 1; t = 1; }
      if (i !== last) { last = i; onActive(i); }
      // Stylus radius for that position, then the arm angle that puts the tip there (law of cosines).
      const r = OUTER - (i + t) * band;
      const phi = (Math.acos(Math.min(1, Math.max(-1, (L * L + d * d - r * r) / (2 * L * d)))) * 180) / Math.PI;
      arm.current?.setAttribute("transform", `rotate(${(base + phi).toFixed(2)} ${P.x} ${P.y})`);
      // A hand on the platter: it turns with scroll speed and stops when the page stops.
      const dy = window.scrollY - lastY;
      lastY = window.scrollY;
      if (!reduce) {
        spin = (spin + dy * 0.35) % 360;
        disc.current?.setAttribute("transform", `rotate(${spin.toFixed(2)} ${C.x} ${C.y})`);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [onActive]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <nav className="ov-deck" aria-label="Sections">
      <svg viewBox="0 0 600 640" className="ov-deck__svg">
        <circle cx={C.x} cy={C.y} r={OUTER + 14} className="ov-deck__plinth" />
        <g ref={disc}>
          <circle cx={C.x} cy={C.y} r={OUTER} className="ov-deck__vinyl" />
          {Array.from({ length: 44 }, (_, k) => (
            <circle key={k} cx={C.x} cy={C.y} r={INNER + 2 + k * ((OUTER - INNER - 4) / 44)} className="ov-deck__groove" />
          ))}
          {TRACKS.map((_, k) => k > 0 && (
            <circle key={`gap${k}`} cx={C.x} cy={C.y} r={OUTER - k * band} className="ov-deck__gap" />
          ))}
          <circle cx={C.x} cy={C.y} r={INNER - 8} className="ov-deck__runout" />
          <circle cx={C.x} cy={C.y} r={62} className="ov-deck__label" />
          <path id="ov-label-ring" d={`M ${C.x - 44} ${C.y} a 44 44 0 1 1 88 0 a 44 44 0 1 1 -88 0`} fill="none" />
          <text className="ov-deck__labeltext"><textPath href="#ov-label-ring">OPEN VINYL · SIDE A · 33⅓ · OPEN VINYL · SIDE A ·</textPath></text>
          <circle cx={C.x} cy={C.y} r={5} className="ov-deck__spindle" />
        </g>
        {TRACKS.map((tr, k) => (
          <a key={tr.id} href={`#${tr.id}`} onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)}
             onFocus={() => setHover(k)} onBlur={() => setHover(null)} aria-label={tr.name}>
            <circle cx={C.x} cy={C.y} r={OUTER - (k + 0.5) * band} strokeWidth={band}
                    className={`ov-deck__band${hover === k ? " is-hover" : ""}`} />
          </a>
        ))}
        <g ref={arm} className="ov-deck__arm">
          <line x1={P.x} y1={P.y} x2={P.x + L - 30} y2={P.y} />
          <rect x={P.x + L - 34} y={P.y - 9} width={40} height={18} rx={3} className="ov-deck__head" />
          <circle cx={P.x} cy={P.y} r={16} className="ov-deck__pivot" />
        </g>
      </svg>
      <p className="ov-deck__caption" aria-hidden="true">{hover === null ? "" : TRACKS[hover].name}</p>
    </nav>
  );
}

/** The close: one field, a real request. */
function Lookup() {
  const [code, setCode] = useState("");
  const [state, setState] = useState<{ status: "idle" | "busy" | "done" | "error"; albums?: (Album & { pressings?: { matched: number } })[]; match?: string; error?: string }>({ status: "idle" });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const digits = code.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 14) { setState({ status: "error", error: "A barcode has 8 to 14 digits." }); return; }
    setState({ status: "busy" });
    try {
      const res = await fetch(`${API}/v1/albums?barcode=${digits}`);
      const body = await res.json();
      if (res.status === 429) setState({ status: "error", error: `Rate limit reached. Try again in ${res.headers.get("Retry-After") ?? "a few"}s.` });
      else if (!res.ok) setState({ status: "error", error: String(body.detail ?? `Error ${res.status}`) });
      else setState({ status: "done", albums: body.albums, match: body.match });
    } catch {
      setState({ status: "error", error: "Couldn't reach the API. Try again in a moment." });
    }
  }

  return (
    <div className="ov-lookup">
      <form onSubmit={submit} className="ov-lookup__form">
        <label htmlFor="ov-barcode" className="ov-label">Barcode, from the back of the sleeve</label>
        <div className="ov-lookup__row">
          <input id="ov-barcode" inputMode="numeric" autoComplete="off" placeholder="0 93624 95217 6"
                 value={code} onChange={(e) => setCode(e.target.value)} className="ov-input" />
          <button type="submit" className="ov-button" disabled={state.status === "busy"}>
            {state.status === "busy" ? "Looking up" : "Look up"}
          </button>
        </div>
      </form>
      <div className="ov-lookup__out" aria-live="polite">
        {state.status === "error" && <p className="ov-warn">{state.error}</p>}
        {state.status === "done" && (state.albums?.length ? (
          <ul className="ov-results">
            {state.albums.map((a) => (
              <li key={a.id}>
                <Cover src={a.cover} className="ov-result__cover" />
                <div><p className="ov-album__title">{a.title}</p><p className="ov-soft">{[a.artist, a.year].filter(Boolean).join(" · ")}</p></div>
                {a.pressings && <span className="ov-soft ov-nums">{a.pressings.matched} pressing{a.pressings.matched === 1 ? "" : "s"}</span>}
              </li>
            ))}
          </ul>
        ) : <p className="ov-soft">No album has this barcode yet.</p>)}
      </div>
    </div>
  );
}

function Cover({ src, className }: { src: string | null; className: string }) {
  // Cover Art Archive images are linked, never stored.
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" loading="lazy" className={className} /> : <span className={`${className} ov-cover--none`}><Mark /></span>;
}

function Mark() {
  return (
    <svg viewBox="0 0 32 32" width="18" height="18" aria-hidden="true">
      <circle cx="16" cy="16" r="14.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" strokeWidth="1" opacity=".45" />
      <circle cx="16" cy="16" r="3" fill="currentColor" />
    </svg>
  );
}
