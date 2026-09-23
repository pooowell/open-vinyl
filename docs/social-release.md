# Social release

The public homepage supports Discogs browsing/search without signing in. A guest can open an album, listen on Spotify, browse public collections, and choose Wishlist or Collection. The pending album/action stays in session storage for 30 minutes; after signup or sign-in, it is saved to the authenticated account before navigation. Retries never toggle an existing save off.

Accounts use immutable lowercase usernames and passwords (12+ characters). Email recovery is not implemented. Better Auth owns sessions and password hashing. Registration, photo uploads, catalog requests and social writes are rate limited; Vercel's platform IP header is hashed for request buckets. Discogs credentials stay on the server.

## Profiles and privacy

- `/u/<username>` is the shareable profile; `/u/<username>/records/<uuid>` is an individual record permalink.
- All existing accounts and new registrations default to private. Signup has an explicit public opt-in. Settings controls profile visibility, wishlist visibility and new-addition activity.
- Public responses allow only catalog data, rating, public review, ownership/wishlist state and addition date. Private notes, location, grading, quantity, value and library row versions are excluded.
- New public additions and reviews create chronological feed events. Existing records and quiet imports do not create events. Changing a pressing preserves the source record's stable public UUID.
- Feed queries recheck current visibility and blocks. Public records, photos and generated share images become unavailable on subsequent requests after a profile is made private. Previously shared copies or screenshots cannot be revoked.
- Follows, public connection lists and symmetric blocking are supported. Blocking removes both directions of following. Public profiles remain accessible to signed-out visitors.
- This release has an in-app feed, not push notifications, comments or likes.

## Setup and photos

Settings supports turntable and speaker model search using a small source-linked catalog in `lib/equipment.ts`, plus arbitrary custom models and HTTPS product links. Empty equipment placeholders are shown until completed. The catalog is a starter list, not a universal live product API. Manufacturer specs/photos are not scraped.

Avatar, turntable and speaker photos are user uploads. JPEG/PNG/WebP input is limited to 4 MB and 25 megapixels; Sharp rotates, strips metadata, resizes to 1200px and outputs WebP up to 750 KB. Each account stores at most three photos in Postgres. Reads enforce profile visibility and use `private, no-store`. For larger adoption, move image bytes behind equivalent access checks in object storage.

## Catalog artwork

Discogs remains the primary metadata/artwork source. Requests use the existing five-hour response cache and shared API budget. Collection records retain catalog snapshots and pressing identity. Collection artwork may represent the album rather than the precise pressing.

Missing or failed covers can fall back to Cover Art Archive after one unambiguous exact artist/album match in MusicBrainz. Only approved front-cover thumbnails on validated HTTPS Cover Art Archive/Internet Archive hosts are displayed. Positive/negative lookup results expire after five hours; a shared database slot limits MusicBrainz requests to one per 1.1 seconds. Upstream failures retain the placeholder. Credits remain visible. No album artwork is copied into generated share images; these are typographic.

Last.fm artwork is not enabled: section 5.1.8 of its API terms excludes audio, images and artwork from the API agreement. It requires separate rights/permission, not merely an API key.

Sources:
- https://musicbrainz.org/doc/Cover_Art_Archive/API
- https://musicbrainz.org/doc/MusicBrainz_API
- https://www.last.fm/api/tos
- https://support.discogs.com/hc/en-us/articles/360009334593-API-Terms-of-Use
- https://vercel.com/docs/headers/request-headers

## Deployment and checks

Run `npm run db:migrate` before serving the new application. `db/002-social.sql` is additive and idempotent; it creates private profile rows, social/media/artwork tables and an activity trigger. It never copies private notes into reviews or publishes an existing collection.

Run `npm run lint`, `npm run test:run`, and `npm run build`. Social tests execute real SQL in PGlite and cover privacy revocation, following/blocking, quiet imports, stable pressing permalinks, review edits and pagination with identical microsecond timestamps. Browser tests should use `scripts/prepare-verification.ts` and its disposable database, never owner records.
