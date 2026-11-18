# openvinyl.dev

The Open Vinyl landing page: a static Next.js site with the CLI and MCP one-liners. No sign-in and no database; the API at api.openvinyl.dev is open (rate-limited per IP).

It also serves the CLI: `public/ov` and `public/install.sh` (`curl -fsSL https://openvinyl.dev/install.sh | sh`).

```bash
npm install
npm run dev -- --port 3001
```
