# openvinyl.dev

The Open Vinyl website: landing page, developer sign-up (email link, no password), and the API key dashboard (create, name and revoke keys, 30 days of usage).

It shares the API's database through the `account` schema (`db/migrations/0013_accounts.sql`). Keys are generated here in the same format the API checks (`src/openvinyl/keys.py`): `ov_live_` plus 32 random characters, stored only as a SHA-256 hash.

```bash
uv run openvinyl migrate        # from the repo root
cp .env.example .env.local
npm install
npm run dev -- --port 3001      # http://localhost:3001
```

Without `RESEND_API_KEY`, sign-in links are printed to the server log.

| Path | What |
|---|---|
| `src/lib/auth.ts` | Sign-in links and sessions (hashed, single use, 15 minutes, 5 per address per 15 minutes) |
| `src/lib/keys.ts` | Create, list and revoke keys; plans; usage by day |
| `src/app/page.tsx` | Landing page; pricing comes from `account.plan` |
| `src/app/dashboard/` | Keys, usage chart, first key created on first visit |
