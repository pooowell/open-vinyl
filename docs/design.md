# Open Vinyl — Design Doc (v2)

Nov 15, 2026 · Justin Powell

Revision of the original "Open Vinyl API" doc. The goal moves from a hosted catalog API to an **open-source platform anyone can run to inventory, identify and grade their own collection, with an API to build on**.

## Problem statement

Serious collectors and record shops rely on two things: knowing the **exact pressing** they own, and grading its **condition** consistently. Shops like Shuga Records do this with trained staff and Discogs. Individual collectors have spreadsheets, a Discogs collection they can't use commercially, or nothing.

The underlying data is already open: Discogs monthly dumps and MusicBrainz core data are CC0. What's missing is software that turns that data into a usable tool. It needs to identify a record from a scan or photo, grade it against a written standard, store it in a collection you own, and expose all of it through an API.

**Open Vinyl** is that software: self-hostable, open source, API-first.

**Baseline: OneMusicAPI.** It's the closest existing product: a paid API that combines MusicBrainz, Discogs, Cover Art Archive, AcoustID, Wikipedia and FreeDB behind one query interface. It has been around since about 2014. Open Vinyl combines the same kinds of sources in its own way:

- It's open source, and you can download the combined catalog.
- Every field records which source it came from.
- It works at the level of a specific pressing, not just a release.
- It adds identification, grading and collection features on top.

## Baseline comparison

| Capability | OneMusicAPI | Open Vinyl |
| --- | --- | --- |
| Search and lookup across combined sources | Yes | Yes (parity target) |
| Multiple query forms (text, barcode, catno, IDs) | Yes | Yes |
| Cover art from several sources | Yes (CAA, Discogs) | Links to CAA only in v1 (licensing) |
| Database downloads | Offered | Versioned CC0 snapshots, free |
| Which source each field came from | Not visible | Every field |
| Pressing-level detail (runouts, color, weight, country variants) | No | Core feature |
| Identify from photo, runout text or audio | No | Yes |
| Condition grading | No | Yes |
| Collection/inventory | No | Yes |
| Open source, self-hostable | No | Yes |

## Users

| User | Need | v1? |
| --- | --- | --- |
| Collector (me first) | Catalog 100–2,000 records fast, know exact pressings, track condition and value | Yes, the primary user |
| Developer | Build apps on a collection or catalog API without Discogs' commercial restrictions | Yes, through the API |
| Small shop | Speed up used-record intake: identify, grade, export listings | Later, as a pilot |

## Goals, non-goals and success metrics

Goals:

- Run locally with one command (`docker compose up`) and own your data
- Add a record by barcode, catalog number, text or photo, resolved to one canonical pressing
- Grade media and sleeve on the Goldmine scale using a guided, explainable rubric
- A documented REST API (OpenAPI) for catalog, collection, identify and grading
- Export to formats people already use: CSV, Discogs inventory upload, Shopify product CSV

**Scope: vinyl only in v1.** The schema doesn't depend on format (`format` is just a field). The vinyl filter is applied only at ingest, so adding CDs or cassettes later means changing a filter, not the design. Ingest rule: keep a release if **any** of its `formats/format@name` values is in the include list.

| Discogs format name | v1 | Why |
| --- | --- | --- |
| Vinyl | Include | The core: LPs, 7" and 12" singles, EPs, promos, test pressings marked as Vinyl |
| Box Set / All Media containing Vinyl | Include | Caught by the "any format is Vinyl" rule |
| Shellac (78s) | Exclude | Different era, different grading |
| Flexi-disc, Lathe Cut | Exclude | Rare; grading rules don't fit |
| Acetate | Exclude | One-offs; revisit if users ask |
| CD, CDr, Cassette, File, DVD, everything else | Exclude | Out of scope for v1 |

Non-goals for v1: price estimates, hosted multi-tenant accounts, social features, cover image hosting, and automatic media grading from audio.

| Metric | Target | How it's measured |
| --- | --- | --- |
| Intake speed | ≥ 60 records/hour for barcoded records | Timed session on my own collection |
| Identification accuracy (top-1) | ≥ 90% | Labeled eval set of 150+ of my records |
| Wrong match at high confidence | ≤ 2% | Same set, confidence ≥ 0.85 |
| Grade agreement | ≥ 80% exact, ≥ 95% within one grade | Rubric grade vs. a second grader on 50 records |
| Cost per identification | < $0.01 average | Logged tokens × price |
| Cross-source link rate | Track; ≥ 60% of vinyl releases with a barcode linked to MusicBrainz | Share of `catalog_release` rows with an MBID |
| Link precision | ≥ 98% | Hand-audit a random 200 links per build |
| Time to first record | < 15 minutes from `git clone` | Fresh-machine test, written in the README |
| API latency, p95 | < 300 ms on reads | Request logs |

## Data sources

These are the same kinds of sources OneMusicAPI uses. Each one is either kept, swapped for something with a cleaner license, or dropped.

| Source | Role in Open Vinyl | License | How we get it | Decision |
| --- | --- | --- | --- | --- |
| **Discogs data dumps** | Main source for pressings: catno, label, format details, country, year, barcodes, matrix/runout | CC0 | Monthly XML dump, stream-parsed | **Use, primary** |
| Discogs API | Nothing | Terms restrict commercial use | n/a | Don't use |
| **MusicBrainz** | Cross-check for releases, release groups, artists, labels, barcodes, tracklists, ISRCs; MBIDs as stable IDs | Core data CC0; tags/genres/ratings CC BY-NC-SA | Full dump, then the Live Data Feed (needs a MetaBrainz account; non-profit tier is $0) | **Use core data; skip non-commercial tables** |
| **Wikidata** | Links between IDs: one item often has Discogs, MusicBrainz, AllMusic and Wikipedia IDs | CC0 | SPARQL or the weekly dump, music items only | **Use, replaces Wikipedia** |
| Wikipedia | Artist and album descriptions | CC BY-SA (attribution and share-alike) | n/a | **Don't copy text**; link to it through Wikidata instead |
| **Cover Art Archive** | Cover, back and label images by MBID | Images belong to their copyright holders | Store CAA URLs, never re-host | **Link only** |
| **AcoustID** | Identify a *recording* from audio, e.g. a needle-drop clip, to narrow down candidates | Database CC BY-SA; free API for non-commercial use, commercial use needs a plan | API with your own key, optional | **Later, optional** |
| FreeDB / GnuDB | CD table-of-contents lookup | Mixed; FreeDB shut down in 2020 | n/a | **Drop**: CD-only, useless for vinyl |
| User submissions | New releases, corrections, runout photos | Contributors agree to CC0 | Review queue | Use |
| **ListenBrainz** | Listening counts per artist and album: a demand signal for rarity and value | CC0 | Dumps twice a month | **Use, later** |
| eBay Browse API | Live active listings matched to a pressing, shown as "on eBay now" | eBay API License: no storing past delisting, no price modeling (§9.5), no redistribution | Each install uses its own key | **Display only, never stored or priced** |
| Popsike, 45cat/45worlds, Discogs prices | Sold prices, singles data | Terms forbid automated collection | n/a | **Don't use** |

**What makes ours different: field-level provenance and fixed source priority.** The merged record never just overwrites. Every field keeps its value from each source plus a chosen value, and the choice follows written rules:

| Field group | Priority | Why |
| --- | --- | --- |
| Pressing details (catno, matrix/runout, format, color, weight, country) | Discogs → user-confirmed → MusicBrainz | Discogs is much deeper on physical variants |
| Tracklist, ISRCs, recording IDs | MusicBrainz → Discogs | MusicBrainz models recordings properly |
| Stable external IDs and links | Wikidata → MusicBrainz relationships | Wikidata is the cross-source hub |
| Artwork | CAA link only | Licensing |

When sources disagree on a chosen field, the record gets a `conflict` flag. That flag is shown in the API and feeds the review queue.

## Pricing

Decided 2026-11-16: **no price data derived from eBay or Discogs.**

eBay's API License Agreement (read 2026-11-16, https://www.edp.ebay.com/join/api-license-agreement):
- §9.5: no using eBay content "to suggest or model prices for items listed on eBay."
- §8.1.4: "average selling price" and site-wide statistics need eBay's express written permission.
- §5: eBay owns content "created or derived therefrom," so a computed median counts.
- §8.1.2(1), §16.3: delete listings once they're no longer public; delete everything within 10 days of termination.
- §9.7, §9.10: no redistribution, no machine learning on eBay content. Sold data is a "Restricted API" (§1, §8.4).

So the plan is:
1. **Live listings, display only.** An install with its own eBay key shows active listings matched to a pressing ("on eBay now"), refreshed within 6 hours, never stored or turned into prices.
2. **Our own price index** from data eBay doesn't own: user-reported purchases and sales (price, currency, condition for record and sleeve, date, venue; a user's own eBay purchase is their data), and partner shop sales. Published CC0 with the user's consent.
3. Later, optionally: ask eBay for written permission, with a working pressing matcher as the pitch.

### How others do it (2026-11-16)

| App | Catalog | Identification | Prices |
| --- | --- | --- | --- |
| RecordScanner (recordscanner.com) | Discogs API | Cover photo first (Google Vision, Gemini, Bing visual search, Weaviate vector DB), then barcode or catno. No runout. | **Discogs marketplace lookups**: "real-time market prices, from the lowest to the highest"; the privacy policy says price checks "search Discogs and calculate a record value." Also lists records on Discogs for the user, and refers collection buyouts to Rough Trade's "We Buy Vinyl." |
| Waxlog (waxlog.com) | Discogs API, synced from the user's Discogs account | None; imports the collection | None; affiliate "find a copy" links |
| Popsike (popsike.com) | None | Free-text search over listing titles | eBay completed sales since 2004, 30M+, records over ~$20. Personal use only; no scraping, no API. |

Takeaway: everyone depends on Discogs, and nobody prices at the pressing level. Pressing-level identification (runout, label, catno) plus an open price history is the gap.

## Architecture

There are three layers. Only the catalog is shared; everything you own stays in your instance.

```
 Discogs dumps ─┐                         ┌─ Web UI (scan, grade, browse)
 MusicBrainz ───┤                         │
 Wikidata ──────┼─► Catalog builder ──► Catalog snapshot ─┐
 CAA (links) ───┘   (stream parse,        (vinyl-only,     │
                     filter, link,         versioned,      │
                     provenance)           CC0)            ▼
                                                     ┌──────────────┐
                                                     │  Open Vinyl  │◄── REST API / SDK
 Barcode, photo, text ─► Identification agent ──────►│   instance   │
 Photos + checklist ───► Grading assistant ─────────►│ (Postgres)   │──► Exporters (CSV,
                                                     └──────────────┘     Discogs, Shopify)
```

**Catalog distribution, the key decision.** Self-hosters shouldn't have to parse 100+ GB of XML. A catalog builder job runs monthly, filters to vinyl formats, merges with MusicBrainz, and publishes a versioned, compressed Postgres snapshot. An instance downloads the snapshot on setup and on updates. A "lite" snapshot filtered by genre, country or decade keeps laptop installs small.

## Data model (core tables)

| Table | Purpose | Key fields |
| --- | --- | --- |
| `catalog_release` | One pressing (read-only, from snapshot) | `id`, `discogs_release_id`, `mb_release_id`, `wikidata_qid`, `master_id`, artist, title, label, `catno`, `barcodes[]`, country, year, `format_tags[]`, `runouts[]`, `cover_art_url`, `conflict` |
| `source_link` | How each cross-source link was made | `release_id`, source, `source_id`, method (barcode, catno+label, wikidata, fuzzy, model, human), confidence |
| `field_provenance` | Each field's value from each source | `release_id`, field, source, value, `is_chosen` |
| `collection_item` | One physical copy you own | `id`, `release_id`, `media_grade`, `sleeve_grade`, `defects` (jsonb), notes, location (box/shelf), `acquired_at`, `price_paid`, status |
| `grading_event` | Grade history and evidence | `item_id`, grades, checklist answers, photo refs, `suggested_by` (human/model), timestamp |
| `photo` | Images attached to an item | `item_id`, kind (cover, back, label, runout, defect), storage path |
| `agent_run` | Observability for every model call | tokens, cost, latency, tools called, outcome, confidence |
| `review_item` | Low-confidence or proposed entries | type, payload, status |

Multiple copies of one pressing are separate `collection_item` rows, each graded on its own.

## Identification agent

Same design as v1. Input is a barcode, photo or text; the output is a canonical `release_id` with `confidence`, `evidence[]` and `alternatives[]`.

- Order: exact barcode → catalog number + label → hybrid search (`pg_trgm` + `pgvector`) → model reasoning only on what's left
- Tools: `lookup_barcode`, `extract_from_image` (cover text, catno, runout etching), `search_catalog`, `get_release`, `compare_pressings`, `flag_for_review`
- Guardrails: structured output, a 6-call step limit, escalate to a stronger model only when the top two candidates are close, never write to the catalog
- **Runout matching is the hard part and the differentiator.** Matrix/runout text is what separates pressings, and it's messy (hand-etched, partial, stylized). Normalize it (case, spacing, common symbols) and fuzzy-match it as its own signal.

## Grading system

Grading is subjective, so the system makes it **consistent and explainable**, not automatic.

**Rubric first, model second.**

1. **Guided checklist.** For media: visible scuffs, light vs. deep scratches, warp, groove wear, label condition, writing or stickers. Did you play it, and are there pops, clicks or skips? For sleeve: ring wear, seam splits, corner dings, writing, fading, water damage.
2. **Deterministic rules map checklist → grade** on the Goldmine scale (M, NM, VG+, VG, G+, G, F, P). For example, "deep scratch that skips → no better than G". The rules are code, versioned and unit-tested, so every grade has a reason you can read.
3. **Optional photo assistant.** A vision model looks at cover and defect photos and *pre-fills checklist items*, such as "ring wear detected, confidence 0.7". You confirm or change each item. The model never assigns the final grade.
4. **History.** Each re-grade is a `grading_event`, so condition changes and disagreements are traceable.

Why this design: model-only grading from phone photos is unreliable, especially for media, where play-testing matters. A transparent rubric with model hints is more trustworthy, testable, and closer to how shops work. It's also a strong interview story about where *not* to use AI.

Grade-agreement eval: grade 50 records yourself, have a second person (ideally a shop employee) grade the same ones blind, then compare rubric output and model hints against both.

## Public API

REST, OpenAPI spec generated from code, API keys per instance, typed client SDK generated from the spec.

| Endpoint | Purpose |
| --- | --- |
| `GET /catalog/releases/{id}`, `GET /catalog/releases?barcode=&catno=&q=` | Catalog lookup and search |
| `GET /catalog/masters/{id}` | All pressings of an album |
| `POST /identify` | Run identification (async for photos, returns a job ID) |
| `GET/POST/PATCH/DELETE /items` | Your collection |
| `POST /items/{id}/grade` | Submit checklist, get rules-based grade + reasons |
| `POST /items/{id}/grade/suggest` | Photo assistant pre-fills the checklist |
| `GET /exports/{format}` | `csv`, `discogs-inventory`, `shopify-products` |
| `GET /review`, `POST /review/{id}` | Review queue |

Extension points: exporters are a small plugin interface (one function: items → file), model providers sit behind one interface (bring your own key or a local model), and webhooks on item create/update come later.

## Stack

| Piece | Choice | Why |
| --- | --- | --- |
| API | Python 3.12, FastAPI, Pydantic | Fast to build, OpenAPI for free, strong for data/LLM work |
| DB | Postgres 16 + `pg_trgm` + `pgvector` | One store for catalog, collection, search and vectors |
| Migrations | SQLAlchemy + Alembic | Standard |
| Dump parsing | `lxml.iterparse` streaming, run as a batch job | Constant memory over 100+ GB |
| UI | Minimal web UI (barcode scan via phone camera) | Intake has to be fast; the API is the real product |
| Packaging | Docker Compose; GitHub Actions for CI and eval runs | One-command install; evals gate merges |
| License | Code Apache-2.0, data CC0 | Commercial use allowed, matching the goal |

## Evals, review queue and observability

- **Identification eval:** 150+ of my own records labeled with the correct Discogs release ID, weighted toward hard cases (reissues, colored variants, country variants, bad photos, worn runouts)
- **Grading eval:** rubric unit tests plus the blind second-grader comparison
- **CI:** any prompt, model or rules change runs the evals and fails if accuracy drops
- **Dashboard:** accuracy, cost per ID, intake speed and review queue size over time

## Milestones

Each one is usable on its own. Approximate effort assumes nights and weekends.

1. **M0 — Discogs slice and collection, about 2 weeks.**
   - Stream-parse the Discogs dump into a vinyl-only slice.
   - Set up the Postgres schema and collection CRUD API, add records by barcode/catno, export to CSV.
   - Package with Docker Compose.
   - *Done when:* I've cataloged 100 of my own records with it.
2. **M1 — Combined catalog (OneMusicAPI parity), about 3–4 weeks.**
   - Ingest MusicBrainz core data and a Wikidata music crosswalk.
   - Link records across sources in rounds, cheapest first: Wikidata IDs → barcode → catno + label → fuzzy title/artist/year. Every link is recorded in `source_link`.
   - Store field-level provenance, apply the source priority rules, and set conflict flags.
   - Add CAA cover links and catalog endpoints with multiple query forms.
   - *Done when:* everything OneMusicAPI can do in the comparison table works, the link rate is reported, link precision is ≥ 98% on the audit, and each source refreshes from a single command.
3. **M2 — Identification agent and evals, about 3 weeks.**
   - Agent tools, runout normalization, the eval set, `POST /identify`, run logging.
   - The agent can now use evidence from both sources.
   - *Done when:* the eval meets the accuracy and cost targets.
4. **M3 — Grading, about 2 weeks.**
   - Checklist UI, rules engine with tests, grade history, photo assistant.
   - *Done when:* grade agreement targets are met on 50 records.
5. **M4 — Platform polish, about 2 weeks.**
   - Publish versioned CC0 catalog snapshots, with "lite" slices.
   - Discogs and Shopify exporters, generated SDK, docs site, hosted demo instance.
   - *Done when:* a stranger can go from `git clone` to a first record in 15 minutes.
6. **M5 — Extensions.**
   - Optional AcoustID needle-drop identification (narrows to recordings; the pressing still comes from runouts and labels).
   - Run a pilot with a Chicago shop and measure records/hour against their current process.

## Key decisions and tradeoffs

| Decision | Chosen | Alternative | Why |
| --- | --- | --- | --- |
| Deployment | Self-hosted, open source | Hosted SaaS | Users own their data; no multi-tenant auth work in v1 |
| Catalog delivery | Prebuilt versioned snapshot | Each instance parses dumps | 100+ GB parse is unreasonable on a laptop |
| Grading | Rules engine + model hints | Model assigns grade | Explainable, testable, honest about photo limits |
| Matching order | Barcode/catno rules first, model last | Model on everything | Most lookups are exact; cost goes where it helps |
| Model provider | Pluggable | Hard-code one | Open-source users bring their own key or local model |
| Genres | Own taxonomy from Discogs fields | MusicBrainz genres | MusicBrainz genres are non-commercial |
| Merge strategy | Keep every source's value and choose by written rules | Last write wins / one merged record | Traceable; disagreements visible; rules can be tuned without re-ingesting |
| Cross-source linking | Rounds from cheapest to most expensive (IDs → barcode → catno → fuzzy → model) | Fuzzy match everything | Precision first; model cost only on the leftovers |
| Descriptions | Link via Wikidata | Copy Wikipedia text | CC BY-SA share-alike would contaminate a CC0 snapshot |
| Artwork | Link to CAA; keep only image embeddings for cover matching | Re-host images | Images aren't CC0; an embedding is enough to match a photo |
| Pricing | Our own sales data (user-reported, partner shops) | eBay-derived price index | eBay's API license forbids modeling prices or averaging selling prices without written permission |
| FreeDB/GnuDB | Drop | Include for parity | CD-only and FreeDB is defunct; no value for vinyl |

## Open questions

- Snapshot size for full vinyl-only catalog. Measure in M0 and decide whether "lite" slices are the default.
- Confirm current Discogs dump and MusicBrainz terms in writing before publishing snapshots.
- Cover Art Archive licensing for showing cover images (linking is the v1 plan).
- Which MetaBrainz tier applies once a hosted demo exists, and what the Live Data Feed requires.
- AcoustID commercial terms if needle-drop identification ships.
- How OneMusicAPI handles Discogs data (dumps or API?), as a data point for our licensing approach.
- Should grading rules follow Goldmine exactly or allow per-user/per-shop strictness profiles?

## FDE competency map

| Component | Competency | Talking point |
| --- | --- | --- |
| Catalog builder | Messy data at scale | Streaming 100+ GB XML; why snapshots instead of per-instance parsing |
| Multi-source catalog | Integrating several external systems | Choosing, swapping and dropping sources on license and value; OneMusicAPI as baseline |
| Entity resolution + provenance | Data modeling under ambiguity | Rounds of linking, field-level provenance, conflict flags, precision audits |
| Runout normalization | Domain depth | Normalizing hand-etched matrix numbers |
| Identification agent | Applied agent design | Tool design, structured output, escalation, human handoff |
| Grading system | Judgment about where AI fits | Rules engine for trust, model as assistant, measured agreement |
| API + exporters + SDK | Building for other developers | Fitting into existing workflows (Discogs, Shopify) |
| Evals in CI | Production reliability | Regressions blocked before merge |
| Self-host packaging | Deploying into someone else's environment | One-command install, docs, time-to-first-record |
| Shop pilot | Customer discovery and outcomes | Measured records/hour vs. their current process |

## API keys and rate limits (added 2026-11-18)

- **Keys.** Keys look like `ov_live_` plus 32 random characters. Only a SHA-256 hash is stored; the full key is shown once. The website (`web/`) issues and revokes keys, and the API (`keys.py`) checks them. They share the `account` schema.
- **Limits.** Each key has a per-minute token bucket and a daily quota (UTC), set by its plan in `account.plan`: free is 60/min and 10k/day, partner is 600/min and 500k/day.
  - Every response carries `X-RateLimit-*` headers.
  - A 429 also carries `Retry-After`.
- **Usage.** Counted in memory and flushed to `account.api_usage` every 5 seconds, so there's no database write per request. Refused requests are counted separately.
- **Revocation.** Takes effect within 15 seconds (the key-lookup cache lifetime).
- **Known limit.** Buckets live in the API process's memory, so this is correct for a single API process. Running several processes behind a load balancer needs a shared store, Redis being the obvious one; otherwise each process allows the full limit.
- **Self-hosting.** Keys are optional unless `OPENVINYL_REQUIRE_KEYS=1`. Without a key, callers are limited by IP (30/min, 1,000/day).
