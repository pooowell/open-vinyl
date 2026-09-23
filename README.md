# Vinyl Destination

A vinyl collection, wishlist, discovery, and social profile app. Next.js, Geist Sans/Mono, Better Auth, and Railway Postgres. Black and white UI with album artwork up front.

## Use it

- Browse popular albums, search, listen on Spotify, and open public collections without signing in. Choosing **Wishlist** or **Collection** carries the album through username/password signup and saves it to your account.
- Open **Your profile → Settings** to publish your collection, edit your bio, or add a turntable and speakers. Equipment supports model search, custom entries, product links and your own photos. Profiles start private.
- Follow collectors, browse their new additions and reviews in **Feed**, and share profile or individual record links. Ratings/public reviews are separate from private notes. See [the social release guide](docs/social-release.md) for privacy and artwork details.

- Search an artist, album, or barcode. Text searches show individual pressings; barcode searches combine pressings of the same album into one match.
- On your phone, use the bottom navigation to move between Collection, Wishlist, Scan, Discover, and Search. Filters tuck away above the covers; record details open as a sheet.
- Tap **Scan**, allow camera access, and hold the sleeve barcode steady. Choose **Collection** or **Wishlist** on the album match. Adding to the collection saves the album immediately. Identify its pressing later from record details. Compare the country, year, catalog number, back-cover notes, and expanded identifiers. Shared barcodes never silently confirm an exact pressing.
- **Use a photo** reads a barcode from an image. You can also enter the printed digits. UPC-A, UPC-E, EAN-13, and EAN-8 scanning is supported. Camera access requires HTTPS (or localhost); the rear camera is preferred when available.
- Click **Collection** or **Wishlist** to save it. Adding a wished-for pressing to the collection clears its wishlist state.
- Collection cards show just the cover and album name. Open the cover for copy details and collection/wishlist controls.
- Confirming a pressing returns to the collection without asking for a condition. You can add Discogs/Goldmine record and sleeve grades later in the record's details, or leave it **Not graded**. No Mint grade or price is assumed for an ungraded copy. **Unopened / factory sealed** is a separate choice; its estimate explicitly assumes Mint vinyl inside. **Finish later** also lets you defer pressing identification; open the album and choose **Identify your pressing** when ready.
- Open a sleeve for pressing information, tracks, notes, condition, shelf location, and copy count.
- **Discover** uses the entire collection to mix related artists, missing albums by artists you own, and Discogs Most Collected vinyl albums. Switch between the three categories or browse the combined feed. Ranking uses shared styles/genres and Discogs collection/want counts; albums already owned, wished for, or hidden are excluded across pressings. Singles, unofficial releases, compilations, and box sets are filtered out. Wishlist is the primary card action; recommendations are saved at album level until you choose a pressing.
- Leaving Search clears the query and results. Focus the search box to reuse one of your last eight submitted searches or scans, or choose **Clear history**. History stays in this browser, scoped to your username; unsent text is not saved.
- Recommendations include **Listen on Spotify**, an `open.spotify.com` link that searches the artist and album. Supported devices can hand the link to the Spotify app; the web player remains available otherwise. It is a search link, not an asserted match to a particular Spotify edition, and requires no Spotify account connection in this app.
- **Library tools** exports a full JSON backup, previews imports, and lets you add records manually.

## Run locally

```sh
npm ci
cp .env.example .env.local
# Fill in the database connection, Discogs token, and a random auth secret.
npm run db:migrate
npm run dev -- --hostname 127.0.0.1 --port 3007
```

Open http://localhost:3007. The first local visit lets the owner choose a password for username `jhn`. No email account is required. The internal email field exists only for Better Auth's schema.

The initial owner setup only works on a loopback development server with an empty user table. Production supports rate-limited username/password registration through `/api/register`; Better Auth’s built-in email signup stays disabled. Keep development bound to loopback.

`DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `OWNER_USERNAME`, and `DISCOGS_TOKEN` stay on the server. `.env.local` and `.env.verification.local` are ignored. Generate an auth secret with `openssl rand -base64 48`.

Railway's public TCP endpoint is needed when connecting from Vercel or your laptop. The default template uses a private CA; `sslmode=require&uselibpqcompat=true` encrypts the connection without validating that CA. For strict server identity verification, configure a trusted service CA and matching certificate hostname. Do not publish database credentials or enable unauthenticated database access.

## Deploy to Vercel

Use a standalone Next.js project. Set the five server environment variables above for production and set `BETTER_AUTH_URL` to the exact HTTPS site origin. Leave `NEXT_PUBLIC_APP_BASE_PATH` blank for a root-domain deployment. Create the owner locally against the production database first, then deploy. Run `npm run db:migrate` after schema changes, before deploying application code. The app does not run migrations during builds or requests.

Preview deployments should use a separate database and auth secret. Never point an untrusted preview at the owner's production library. `ALLOW_LOCAL_LIBRARY` is a development-only option and does not permit public fallback access.

## Bring over the old browser library

IndexedDB is isolated by origin and browser. If the old and new sites use the same origin, **Library tools → Bring over your old library** downloads an original backup before importing. If the new site uses a different hostname, export JSON from the old site in the browser that contains the records, then use **Import a backup** here. Nothing reads or clears the old library automatically.

Imports retain owned/wishlist/hidden states. Explicit Discogs release selections are preserved. Old automatic enrichment sometimes guessed the first result, so those records are marked as unidentified instead of pretending the pressing is correct. Unsaved suggestions are skipped. Reimporting a backup does not duplicate the same release; existing notes, grading, and the larger copy count are preserved. A backup may contain up to 5,000 entries.

## Persistence and privacy

All private collection reads/writes authenticate the signed-in user and scope queries by user id. Public profile reads use an explicit allowlist of safe fields and check sharing settings. A browser cannot query Postgres directly. Writes require the matching origin, validate record data, and use row versions to reject stale updates. The UI confirms a save only after the database commits. The library refreshes when you return to the tab and once a minute while visible. Failed cloud requests never fall back to browser-only storage.

The UI uses a session cookie managed by Better Auth. Production cookies are secure/HTTP-only; login attempts are rate limited in Postgres. Public registration is rate limited; profiles default to private and no email recovery is available yet. JSON backups include private notes—store them accordingly.

The barcode decoder loads only when opened. Camera frames and selected photos are processed on-device; only the decoded number goes to catalog search. Closing the scanner, choosing a photo, or leaving the page stops the camera. Returning to a paused scan requires tapping **Resume camera**.

Discogs catalog calls run on the server with a shared rate budget and a five-hour response cache. A record's current pressing details and tracklist are fetched when opened. Saved artwork/metadata are a snapshot from when a record was added or details were saved. Owned/wishlist state and notes belong to the app, with no writes to a Discogs account.

Copy values use the selected release's condition-specific Discogs price suggestion, in the currency returned by Discogs. Seller settings must be completed on the account associated with `DISCOGS_TOKEN` before that endpoint is available. Missing suggestions remain **Estimate unavailable**, never zero. Lowest current listing prices appear separately and are not used as estimates. Sleeve condition, shipping, and fees are excluded; estimates are not guaranteed sale prices. Values are fetched when opened and refreshed while visible, without storing a price history or mixing currencies into a collection total.

Pressing changes use an atomic, version-checked update and retain copy notes, location, quantity, and grades. Copy fields live in the existing JSONB record. The social release additionally requires the additive `002-social.sql` migration. Older records and backups receive compatible defaults.

## Verify

```sh
npm run lint
npm run test:run
npm run build
```

Tests cover Postgres isolation, competing writes, import deduplication, note preservation, distinct pressings, barcode album grouping, atomic pressing changes, condition-specific valuations and unavailable prices, invalid data, recommendation balancing and exclusions, master-to-pressing lookup, and search history. Postgres unit integration checks use PGlite. `scripts/prepare-verification.ts` creates a separate disposable Railway database for full browser checks; it never changes the owner's account. The fixture password is only for that test database. Remove the test database and `.env.verification.local` when finished.

Barcode checks include check digits, leading zeroes, UPC-E expansion, photo decoding, synthetic video decoding, denied permission, and camera cleanup after closing or leaving the page. Browser verification uses an isolated local preview and synthetic camera streams. Real camera focus, glare, and permissions should also be checked on a physical iPhone/Android device.

This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC.
