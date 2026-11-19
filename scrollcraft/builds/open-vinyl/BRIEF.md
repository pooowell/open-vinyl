# Open Vinyl: scroll-craft brief

**Self-authored under explicit creative delegation.** The owner said "use your judgement please" in
answer to all eight interview questions (2026-11-18). Decisions below are mine; evidence is what the
owner said earlier in the same session, quoted where it exists.

## The eight topics

1. **Vibe.** Authored: *a listening booth for developers*. Quiet, dense, exact. References: the back
   of a 1970s LP sleeve (tracklist, matrix and catalog numbers set small and precise), a turntable
   tonearm settling into the run-out groove, a library card-catalog drawer.
   Evidence: owner chose monochrome, near-black, clean sans everywhere ("Stay monochrome", "Clean sans
   everywhere"); praised a modern API landing page as "an excellent example".
2. **Journey.** Authored, keeping the owner's content: a barcode answered → one album's pressings
   narrowed to a single copy → that copy, close up → the catalog behind it → the same calls as agent
   tools → apps already running on it → the visitor's own lookup.
   Evidence: owner's first ask for the site: "one request a barcode in, the album out".
3. **Energy curve.** Calm open, rising through the narrowing to the loudest moment, then quieter and
   denser, ending still.
4. **Feeling and the one moment.** See curve and peak below.
5. **The one thing no other site does.** Authored: the page is a record. A tonearm tracks the scroll
   across the record's bands, one band per section, and comes to rest in the run-out groove where the
   visitor types their own barcode.
6. **Range.** Authored: *dense*, information-forward, small precise type, inside the owner's
   monochrome. Earned by a data product (uniqueness.md §5).
7. **One world or scenes.** Authored: distinct scenes. The subject is a tool, not a journey through a
   place, so worldflight would be decoration.
8. **Assets.** No photography, footage or kie.ai key. Using: the Open Vinyl mark, the Vinyl
   Destination wordmark, Cover Art Archive covers (linked, not stored), and real API responses
   captured from the API (`web/src/data/examples.json`, `web/src/data/v2.json`). No generation, no spend.

## Grammar: Live surface (§2.3)

The honest pitch for an API is "watch what it does". Every panel computes from real responses, so the
honesty rule holds. Why the other seven lost:
- Filmic one-shot: needs footage we don't have, and an API has no single emotional arc to carry.
- Chaptered editorial: there is no long-form argument; the docs already do that job.
- Continuous world: no real geography; would be scenery around a tool.
- Typographic poster: the asset here is data, not a sentence.
- Gallery / catalog: close (it is a catalog), but its objects are records, and covers belong to the
  rights holders; we can't build a walkable collection out of art we don't own.
- Split stage: no two-sided argument.
- Rhythmic cutlist: wrong energy for a reference tool.

Grammar consequences: app chrome instead of a marketing bar (a request bar showing the call the page
is making); the hero is the surface already in a state; the close is an actual input. Bans honoured:
no scrub, no kinetic, no spotlight, drift limited to two stops, no 6rem section headings.

## Signature move: the tonearm

A record sits at the right edge of the screen, its grooves split into one band per section. A tonearm
tracks the scroll: the stylus moves from the outer band toward the label as the visitor reads, and the
record turns only while they scroll, stopping when they stop (a hand on the platter). Each band is a
real link (needle drop). At the close the stylus reaches the run-out groove, the place a real record
carries its identifying etching, and that is where the page's one input lives.

## Journey and feeling curve (curve first)

| # | Beat | Feeling | What causes it |
|---|---|---|---|
| 1 | Barcode | Recognition | a barcode they could be holding, already answered: request, album, matched pressings |
| 2 | Narrow (PEAK) | Tension into awe | 674 pressings of one album as 674 marks; filters land one by one until one mark is lit |
| 3 | The copy | Intimacy | that single copy, close up: where and when it was pressed, its tracks |
| 4 | Catalog | Confidence | the scale behind it, counted: 8.1M pressings, by decade |
| 5 | Agents | Curiosity | the same calls as six agent tools, travelling sideways |
| 6 | Built on it | Trust | apps already running on it, listed like clients in a console |
| 7 | Run-out | Resolve | the needle at rest, one field, their own barcode, a real answer |

**The peak.** Act 2. A visitor would say: *"I scrolled and it narrowed 674 copies of The Dark Side of
the Moon down to the one pressed in Jacksonville in 1973."* It gets the largest span (3.4vh) and the
quietest act before it.

**Tell-someone sentence.** It's the site where scrolling narrows every pressing of an album down to
the one copy in your hands.

**Authored silence.** The last ~12% of act 2 holds on the single lit mark with nothing changing. That
is intended, not dead scroll.

## Score

| Beat | Device | Why this one |
|---|---|---|
| Barcode | `flow` + `parallax` | the surface already in a state; three planes (request, response, cover) at different rates give the hero depth without footage |
| Narrow | `pin` + `--sc-p` (bespoke) | the frame holds while the filter state advances; the count is real at every step |
| The copy | `reveal` | a wipe is a change of state: one mark becomes one record |
| Catalog | `count` (flow, on entry) | real totals landing, dense table beside them |
| Agents | `pan` | six tools read as breadth, not hierarchy |
| Built on it | `flow` + `in` | a console list, staggered in |
| Run-out | input (bespoke) | the grammar's close: an actual field that calls the live API |

Families: flow/parallax, pin, reveal, count, pan, flow-in, input. Seven acts, about 10.7 viewport
heights. No family twice in a row.
