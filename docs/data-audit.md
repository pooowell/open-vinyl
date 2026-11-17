# Data audit (2026-11-17)

What the loaded data actually contains, per vinyl pressing, and what's missing.
Source: Discogs 2026-11-01, MusicBrainz 2026-11-14, Wikidata 2026-11-16, catalog build 2026-11-16.

Rebuild the flag table (one row of yes/no per pressing, ~3 min) and query it any way you like:

    psql -d openvinyl -f src/openvinyl/sql/audit.sql
    select decade, avg(has_barcode::int) from audit.pressing group by 1;

## Overall (8,095,349 vinyl pressings)

| Field | Has it | Verdict |
|---|---|---|
| Format size (7"/12"/LP…) | 100% | complete |
| Tracklist | 100% | complete; durations only 44% |
| Country | 98.6% | complete |
| Label | 97.4% | plus 2.6% "Not On Label" (self-released) |
| Catalog number | 95.9% | best identifier we have |
| Year | 82.9% | **1.38M have no year**, 785k of them inside a master (could inherit a range) |
| Full release date | 16% | rarely knowable before 2000s |
| Speed (RPM) | 42% | mostly implied by size; derive, don't collect |
| Credits / notes | 61% / 61% | |
| Matrix / runout | 44% | 43% have both sides. **User-only** for the rest |
| Pressing plant | 30% | partly derivable from runout marks (e.g. "SNA", "MPO", "DcBφs") |
| Mastering / lacquer cut | 12% | same: runout signatures |
| Barcode | 13.3% | MusicBrainz adds only 0.07% |
| Discogs master | 70.5% | +our grouping, see catalog |
| MusicBrainz link | 6.5% | enrichment, not coverage |
| Front cover image | 3.7% | **biggest gap for photo identify**; Discogs dumps contain no images |
| Wikidata (album level) | 13.2% | |
| Exact duplicate entries | 0.3% | 12.6k groups identical except id; the difference is in photos we don't have |

## By decade (% of pressings)

| Decade | Pressings | Full date | Catno | Barcode | Runout | Plant | Master | MB | Cover |
|---|---|---|---|---|---|---|---|---|---|
| 1950s | 301k | 2 | 99 | 0 | 57 | 25 | 77 | 5 | 3 |
| 1960s | 1.01M | 3 | 99 | 0 | 54 | 32 | 74 | 5 | 3 |
| 1970s | 1.49M | 3 | 98 | 0 | 50 | 40 | 73 | 6 | 4 |
| 1980s | 1.41M | 5 | 98 | 13 | 46 | 42 | 72 | 8 | 5 |
| 1990s | 659k | 7 | 95 | 27 | 39 | 25 | 73 | 9 | 4 |
| 2000s | 535k | 22 | 94 | 24 | 32 | 17 | 71 | 14 | 5 |
| 2010s | 668k | 52 | 93 | 38 | 39 | 26 | 76 | 11 | 6 |
| 2020s | 635k | 63 | 91 | 47 | 35 | 22 | 75 | 5 | 3 |
| no year | 1.38M | 2 | 93 | 2 | 39 | 21 | 57 | 1 | 1 |

Gaps sort into three kinds:

- **Can't exist.** Barcodes before ~1975, exact dates for most pre-2000 records.
- **Derivable.** Speed from size, plant and mastering from runout marks, year ranges from the master.
- **Only users can fill.** Runouts for the 56% without them, cover and label photos, and anything physical
  (color, inserts, condition). The app's job is to collect these.

## Case study: 2001

About 61k vinyl pressings. It's mostly not albums: Electronic is 41k, and 12" singles, white labels
and promos dominate. White labels and promos have ~3–4% barcodes, LP albums 50%.

Round trip (`uv run python eval/codes.py 2001 300`): search each random pressing by its own codes.

| Query | Pressings that have it | Found | Ranked #1 (ties ok) | #1 alone | Right album #1 |
|---|---|---|---|---|---|
| barcode | 28% | 98% | 98% | 84% | 96% |
| catno | 95% | 99% | 99% | 44% | 88% |
| catno + label + country | 95% | 100% | 100% | 60% | 99% |
| runout side A | 32% | 99% | 99% | 79% | 99% |
| catno + runout | 30% | 100% | 100% | 85% | 100% |

When codes tie, the tied pressings mostly differ only in format details (color, limited, insert).
Codes can't tell those apart: it takes a photo or a question to the user.

Text search, ten 2001 albums ("daft punk discovery", "jay-z blueprint", "gorillaz gorillaz", …): 10/10 at
rank 1 after two ranking fixes (ignore "the", add whole-string similarity).

## Fixed during the audit

- Code normalization in Python was ASCII-only, while SQL keeps any Unicode letter. Runouts with "φ"
  (Decca/Universal "DcBφs" marks) and non-Latin text could never match.
- Album ranking: "jay-z blueprint" returned a one-off sampler above *The Blueprint*, and "gorillaz gorillaz"
  missed the self-titled album.

## Not yet audited

- Agreement between sources beyond barcodes (year, country, tracklist: Discogs vs MusicBrainz).
- Quality of the 67k "probable master" and 44k "grouped" links, which needs a hand-checked sample.
- Runouts shorter than 4 characters ("SST", "JAN") are rejected by search. They're plant marks, not identifiers.

## Derived fields (added 2026-11-17)

`openvinyl derive` (also run at the end of `build-catalog`) fills fields the sources leave empty.
It writes `derived.pressing_value` and never overwrites source data. Each value names its rule
and confidence. Each build writes the rule metrics to `derived.rule_run`; compare runs with
`openvinyl derive --report` or `GET /v1/derived/rules`.

| Rule | Values added | How it's tested | Precision |
|---|---|---|---|
| `speed.lp_33`: "LP" → 33⅓ | 3.72M | Discogs' own definition of LP | n/a* |
| `speed.7in_45`: 7" single → 45 | 341k | 7" singles that state one speed | 95.2% |
| `year.album_earliest`: not earlier than the album's first dated pressing | 614k | leave-one-out on 4.5M dated pressings | 96.3% |
| `year.barcode_1974`: barcode → 1974 or later | 15k | 1.04M dated pressings with a barcode | 99.8% |
| `mastering.runout_mark` | 102k | 10% holdout | 96.7% |
| `plant.runout_mark` | 80k | 10% holdout | 96.6% |

\* Speeds that are stated are biased. People mostly record the speed when it's unusual, and 75% of
12" LPs with a stated speed say 45 RPM. Learning speed from labeled rows would get the 3.7M
unlabeled LPs wrong, so `speed.lp_33` rests on the definition and isn't measured.

Runout marks are mined from the data. A word in a runout counts as a mark if it appears on at least 100
pressings with a known company, spread across at least 10 labels, and names the same company at least
90% of the time. That gives 578 marks (MPO, STERLING, MASTERDISK, SNA, ORLAKE, PCMJR …).
`derived.runout_mark` also takes `manual` rows, which survive rebuilds. `derived.runout_mark_block`
rejects mined marks. Candidates to check: ASIDE, BSIDE, TEN, SEVEN, EIGHT. They are words that sit
next to a real mark, not marks themselves.

Caveat: the holdout precision is measured on pressings that already have a credit. Pressings without
one may differ (smaller labels, bootlegs), so the real accuracy on new values is probably a bit lower.
Contributions are how we'll find out.
