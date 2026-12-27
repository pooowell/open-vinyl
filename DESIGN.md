# Open Vinyl — Design System & Brand Guidelines

> **Single source of truth for brand assets, color tokens, typography, voice, and UI patterns across Open Vinyl (`openvinyl.dev`, `docs.openvinyl.dev`, and `brand-kit/`).**
> Read this file before designing, creating, or modifying any page, component, doc theme, copy, or brand asset in `open-vinyl`. Keep visual and tonal alignment with sibling consumer app [`cr8d`](../vinyl-destination/DESIGN.md) under **Tiny Portal LLC**.

---

## 1. Workflow & Review Rules

1. **Mockup before code:** Always present visual mockups (HTML/preview) and get user approval **before** implementing or pushing visual redesigns to `main`.
2. **Verification gates (`open-vinyl/web`):** Before pushing website changes, pass `npx tsc --noEmit`, `npm run lint`, and `npm run build`. Visually verify both desktop and **390×844** mobile viewports (dark mode) with zero horizontal overflow.
3. **Keep public repo secret-free:** Never commit credentials, private hostnames, or internal operational details into `open-vinyl`.
4. **Releases & Conventional Commits (`release-please`):** Always use Conventional Commit prefixes (`feat:`, `fix:`, `perf:`, `docs:`, `chore:`, `refactor:`, `test:`) on `main` so `.github/workflows/release-please.yml` maintains `CHANGELOG.md` and keeps `pyproject.toml` + `src/openvinyl/__init__.py` (`# x-release-please-version`) in sync. Keep `GET /v1/health` returning `version`, `commit`, `catalog_age_days`, and `stale`. Use commit footer `Release-As: 1.0.0` when cutting an explicit major release.

---

## 2. Brand Identity, Marks & Typography

### Name, Domains & Contact
- **Product Name:** `Open Vinyl` in prose, titles, and metadata; custom **`OPEN VINYL`** wordmark in brand lockups, hero, headers, and OG cards.
- **URLs:** Site `https://openvinyl.dev` · API `https://api.openvinyl.dev` · MCP `https://api.openvinyl.dev/mcp` · Docs `https://docs.openvinyl.dev` · Contact `hello@openvinyl.dev`.
- **Parent Studio:** **Tiny Portal LLC** (`https://tinyportal.studio`).

### Logo Mark & Wordmark (`brand-kit/`)
- **Primary Icon Mark (`brand-kit/icon.svg`):** Thorny Cybersigilism / Y2K Metal orbital vinyl ring pierced vertically by a razor-sharp `V` (`viewBox="0 0 876 876"`, `fill="currentColor"`).
  - Use the **Icon Mark** for the **top-left corner navbar link** on `openvinyl.dev` (standalone, with no wordmark beside it) and across **all icon slots** — browser favicons (`32×32`, `icon.svg`), Apple touch icon (`180×180`), Mintlify favicon, GitHub/social avatars, and empty-cover fallbacks.
  - **Never place the Icon Mark next to the hero title or `OPEN VINYL` wordmark on `openvinyl.dev`.**
  - **Never add a white outer border or white padding box around the mark on dark surfaces.**
- **Primary Wordmark (`brand-kit/wordmark.svg`):** Custom spiky death-metal / Cybersigilism **`OPEN VINYL`** lettering (`viewBox="0 0 994 432"`, `fill="currentColor"`).
  - Reserved strictly for the hero centerpiece on `openvinyl.dev`, Mintlify docs navbar, OG share cards, and brand kit. Never use gothic/blackletter display fonts for general UI headings or body prose.
- **Lockup Pairing:**
  - **Horizontal Navbar Lockup (`logo-dark.svg` / `logo-light.svg`):** Icon Mark left + `OPEN VINYL` wordmark right at optically matched height (~`1:1` icon-to-wordmark height ratio, tight balanced gap).
  - **Stacked Lockup (`lockup-stacked-*.png`):** Icon Mark centered above `OPEN VINYL` wordmark for square social/editorial placements.

### Brand Kit Inventory (`open-vinyl/brand-kit/`)
| Asset | Spec | Usage |
| --- | --- | --- |
| `icon.svg` | Vector `currentColor` (`876×876`) | Inline React mark, scalable web icon |
| `icon-dark.svg` / `icon-light.svg` | Framed vector (`1024×1024`) | Favicons, Mintlify `favicon.svg` |
| `wordmark.svg` | Vector `currentColor` (`994×432`) | Inline React wordmark, hero, headers |
| `logo-dark.svg` / `logo-light.svg` | Horizontal vector (`470×156`) | Mintlify docs navbar, compact horizontal headers |
| `icon-dark.png` / `icon-light.png` | `1024×1024` solid `#0b0b0b` / `#ffffff` | Social avatars, store/directory listings |
| `icon-transparent.png` / `icon-transparent-dark.png` | `1024×1024` RGBA transparent | Chalk `#f5f5f5` (dark bg) / ink `#0b0b0b` (light bg) |
| `wordmark-dark-transparent.png` / `wordmark-light-transparent.png` | `1600×700` RGBA transparent | Standalone wordmark placements |
| `lockup-horizontal-{dark,light}[-transparent].png` | `1600×480` | Wide headers, partner pages, decks |
| `lockup-stacked-{dark,light}[-transparent].png` | `1024×1024` | Square editorial / social cards |
| `apple-touch-icon-180.png` | `180×180` solid `#0b0b0b` | iOS / webclip touch icon |
| `favicon-32x32.png` / `favicon-dark-32x32.png` | `32×32` RGBA | Browser favicons |
| `og-image.png` | `1200×630` matte `#0b0b0b` | Open Graph / social share preview |
| `open-vinyl-brand-sheet.png` | `1800×1020` | Master monochrome brand sheet |

### Typography
- **UI & Editorial Headings (`--font-sans`):** `Geist` (tight negative tracking `-0.03em` to `-0.04em` on large headlines, crisp weight `500`–`600`).
- **Code, Endpoints & Data (`--font-mono`):** `Geist Mono` (REST routes, `curl`/CLI/MCP commands, tabular catalog metrics, eyebrows).

### Official Copy, Attribution & Voice
- **Tagline:** `The open API for vinyl records.`
- **Default `<title>`:** `open vinyl — vinyl record api` (all-lowercase Tiny Portal LLC standard; subpage template: `%s · open vinyl`; Mintlify docs site name: `open vinyl docs`).
- **Catalog Sources:** Built from **Discogs** and **MusicBrainz** CC0 open data, with linked **Cover Art Archive** artwork. *(Wikidata enrichment is retired — do not advertise Wikidata as an active data source in landing or footer copy.)*
- **Footer Attribution:** `© 2026 Tiny Portal LLC` (`https://tinyportal.studio`) · `hello@openvinyl.dev` · concise non-affiliation / Cover Art Archive rights-holder notice · links to `Docs`, `Privacy`, `Terms` (keep `cr8d` in the Spotlight section, not in the footer).
- **Consumer App Spotlight:** Feature **`cr8d`** (`https://cr8d.app`) with its official 2×2 brick mark (never framed with a white outer border) and tagline `share what you spin. a vinyl record collection app.` Never reference legacy *Vinyl Destination* or `vd.openvinyl.dev`.
- **Voice Rules:** Direct, developer-native, calm, zero hype. Show real requests, real pressings, and exact catalog numbers; strip buzzwords and filler.

---

## 3. Color System (Strict Monochrome — 1:1 Parity with `cr8d`)

Dark theme by default on `openvinyl.dev` (`color-scheme: dark`). **Album cover art supplies the color; all UI chrome stays matte black and chalk white.**

| Token | Hex | Usage |
| --- | --- | --- |
| `--background` | `#0b0b0b` | Page canvas, solid sticky header, OG cards |
| `--surface` | `#111111` | Code panels, terminal frames, stat cards, example containers |
| `--raised` | `#191919` | Hover states, active pills, subtle secondary surfaces |
| `--foreground` | `#f5f5f5` | Primary text, primary white pill CTAs, brand mark/wordmark |
| `--secondary` | `#a1a1a1` | Secondary copy, eyebrows, mono captions, inactive nav links |
| `--line` | `#292929` | 1px hairlines, panel dividers, ghost button borders |

### Strict Monochrome Guardrails
- **No decorative glow/haze:** Do **not** add blurry radial backdrop glows or white drop-shadow halos around primary buttons. Rely on clean contrast (`#f5f5f5` on `#0b0b0b`) and `1px` `#292929` hairlines.
- **No color leaks into chrome:** Do **not** color terminal prompts (`$`), copy confirmations, or status pills mint green (`#7ed69c`). Keep interactive developer chrome strictly monochrome.
- **Solid sticky headers:** Sticky navigation bars use solid `bg-background` (`#0b0b0b`) with a `1px` `#292929` bottom hairline rather than translucent blur that lets scrolled content bleed through.
- **Docs (`docs.openvinyl.dev`):** Mintlify defaults to dark mode (`#0b0b0b` / `#f5f5f5`) with clean light-mode inversion (`#ffffff` / `#0b0b0b`) using `logo-dark.svg`, `logo-light.svg`, and `icon-dark.svg` as `favicon.svg`.

---

## 4. Layout & Responsive Invariants

- **Zero horizontal overflow at `390px`:** `<main>` enforces `overflow-x-clip`; every CSS Grid / flex container holding code blocks, URLs, or album rows must carry `min-w-0` so long endpoints or track titles scroll cleanly inside their code container or truncate without widening the viewport.
- **Motion discipline:** Respect `prefers-reduced-motion: reduce` across all animations (typing effects, reveal transitions, counters).
