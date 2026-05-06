# Vinyl Destination

Standalone local-first vinyl collection app for `vinyl-destination.prollynothing.xyz`.

## Development

```bash
npm install
cp .env.local.example .env.local
npm run dev
```

Open `http://localhost:3000`.

## Environment

- `DISCOGS_TOKEN` enables Discogs search, enrichment, trending, and classics. Without it, trending/classics use local fallback picks and manual search returns a configuration error.
- `NEXT_PUBLIC_APP_BASE_PATH` is optional. Leave it blank for root-domain deployments, or set `/apps/vinyl-destination` when mounting inside another site path.

## Data Model

- Spotify files are parsed in the browser.
- Raw Spotify export files are not uploaded or stored.
- IndexedDB stores normalized albums, tracks, and import summaries.
- localStorage stores small UI settings.

## Verification

```bash
npm run test:run
npm run lint
npm run build
```
