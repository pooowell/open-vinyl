# Vinyl Destination

A small app on top of the Open Vinyl API: sign in with an email link, scan the barcodes on your records to build your collection, share it, and compare collections with friends.

## Features

- **Email magic-link sign-in.** No passwords. In development the link is printed to the server log; set `RESEND_API_KEY` to email it.
- **Scan.** The phone camera reads UPC/EAN barcodes on the device (the browser's `BarcodeDetector`, with ZXing loaded as a fallback). Only the digits are sent. You can also type them.
- **Album first.** A barcode adds the album straight away. If the barcode is on several pressings, you can pick yours or leave it at album level.
- **Share link.** Anyone with the link can view your collection. A signed-in viewer sees a comparison: albums you both have (and how many are the same pressing), only theirs, only yours. The link can be regenerated, which retires the old one.
- **Friends.** Add friends by handle, or from a shared collection page. Friends can compare any time from **Friends**.

## Run it

Needs the Open Vinyl API running and the database migrated (see the repo root README).

```bash
# from the repo root
uv run openvinyl migrate                # creates the app schema (0013_app.sql)
uv run openvinyl serve --port 8765      # the catalog API

# in app/
cp .env.example .env.local
npm install
npm run dev                             # http://localhost:3000
```

The camera needs HTTPS outside `localhost`. To test on a phone on your network, run `npx next dev --experimental-https` and open the https URL.

## How it's built

| Path | What |
|---|---|
| `src/lib/auth.ts` | Magic links and sessions. Tokens and session ids are random; only SHA-256 hashes are stored. Links are single-use, expire in 15 minutes, and are limited to 5 per address per 15 minutes. |
| `src/lib/catalog.ts` | Client for the Open Vinyl API. The app has no private access to the catalog. |
| `src/lib/collection.ts` | Collections, friendships and the comparison (matched by album). |
| `src/app/actions.ts` | Server actions. Each one re-reads the session, and the album or pressing being added is looked up again on the server. |
| `src/app/scan/camera.ts` | On-device barcode reading. |
| `db/migrations/0013_app.sql` (repo root) | The `app` schema: accounts, login tokens, sessions, collection items, friendships. |

Next.js 16 with Cache Components turned off: nearly every page is per-user, so pages render on request.

## Not in v1

Wishlists, record condition, multiple copies of the same pressing, profile pages, notifications for friend requests, account deletion from the UI, and API rate limiting.
