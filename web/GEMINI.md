# Open Vinyl Web Portal (`web/`) — Directory Rules

This subdirectory holds the Next.js 16 + React 19 + Tailwind CSS 4 site for `openvinyl.dev` and the POSIX `ov` CLI scripts (`web/public/ov`, `web/public/install.sh`).

## Verification Commands

Run inside `web/` whenever files in `web/` change (matches the `web-build` and `cli-check` CI jobs):

```bash
npm ci
npm run lint
npx next typegen
npx tsc --noEmit
npm run build
```

When modifying `web/public/ov` or `web/public/install.sh`, keep strict POSIX `/bin/sh` compatibility (no bashisms) and run:

```bash
sh -n public/ov && sh -n public/install.sh
shellcheck -S error public/ov public/install.sh
```
