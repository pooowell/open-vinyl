# Changelog

## [1.0.0](https://github.com/pooowell/open-vinyl/compare/v0.2.0...v1.0.0) (2027-01-01)


### Features

* 500px/1200px covers, batch album match endpoint, WEA barcode fallback, and MB/CAA cover coverage ([#5](https://github.com/pooowell/open-vinyl/issues/5)) ([84e66be](https://github.com/pooowell/open-vinyl/commit/84e66be517819f21c58214e8fb4ff6456a01ac31))
* add API request telemetry, hidden admin API, and ops.openvinyl.dev command center ([bb307c5](https://github.com/pooowell/open-vinyl/commit/bb307c5c165884fbae1d8b06a41c7cb6e552d8c0))
* add per-platform MCP client attribution for ops dashboard ([e461154](https://github.com/pooowell/open-vinyl/commit/e4611541abbe663a16b6444f8831e612c942d58c))
* add read-only MCP tool annotations and multi-harness plugin bundle ([b511a81](https://github.com/pooowell/open-vinyl/commit/b511a813607cbacfd998ff241619c76f25a22cc5))
* add reusable 5-node refresh DAG, pipeline CLI, and B1 enrichment (ISRC bridge, pressing MB linking, fuzzy covers) ([#9](https://github.com/pooowell/open-vinyl/issues/9)) ([120911d](https://github.com/pooowell/open-vinyl/commit/120911d5bbc2fd3b3f0e1999f8092b69e3778dc9))
* **admin:** add consumer attribution, cr8d traffic series, and MCP prober detection ([872fe14](https://github.com/pooowell/open-vinyl/commit/872fe14b9ad834aa1d7ffe8d963dc35beecaf36f))
* **api:** add batch pressing/album lookups, artist/label traversal, and root llms.txt ([97104f1](https://github.com/pooowell/open-vinyl/commit/97104f1811d5221dabaa3ed0d8fd6bf34eaeceb1)), closes [#17](https://github.com/pooowell/open-vinyl/issues/17) [#18](https://github.com/pooowell/open-vinyl/issues/18) [#19](https://github.com/pooowell/open-vinyl/issues/19)
* **api:** add discover, batch barcodes, tracklist include, runout filter, and Spotify ID bridge ([5c3a2d6](https://github.com/pooowell/open-vinyl/commit/5c3a2d6a7bd05eac16818d09bc88e7d4c973b28f))
* configure Vercel Functions hosting, Neon PgBouncer pooling, CDN caching, and Upstash rate limits ([e4f4b56](https://github.com/pooowell/open-vinyl/commit/e4f4b5630f6b91396159bb36ba5d7fefee2ef48c))
* **mcp:** add parameter descriptions, bounds, and enums to all 19 tools ([12b2917](https://github.com/pooowell/open-vinyl/commit/12b29178607b10b7c7e4cf1923cff099d90638f4))
* production hardening (503 DB handler, MCP batch match, fast psycopg publish, updated Vercel/Neon legal pages) ([#6](https://github.com/pooowell/open-vinyl/issues/6)) ([ea56d0e](https://github.com/pooowell/open-vinyl/commit/ea56d0e08e8d0b7c8f3a063efd5db58a221bb012))
* **publish:** zero-downtime atomic blue/green table swap and P2206 wikidata trim ([#11](https://github.com/pooowell/open-vinyl/issues/11)) ([230a8d8](https://github.com/pooowell/open-vinyl/commit/230a8d89bc41e3d8f5d300280f81ed6a8a76f9aa))
* Vercel Functions hosting, Neon PgBouncer safety, CDN caching, and Upstash rate limiting ([afc0a69](https://github.com/pooowell/open-vinyl/commit/afc0a698a973c18b21095f2e0763291613ab1a06))


### Bug Fixes

* add root app.py Vercel entrypoint and read Vercel KV_REST_API_* env vars ([2fcb57c](https://github.com/pooowell/open-vinyl/commit/2fcb57c6332baa993bcb8b1ac679e96ef70c53a2))
* **api,ops:** P0 stability fixes, connection pooling, and GitHub Actions CI ([f89357f](https://github.com/pooowell/open-vinyl/commit/f89357f20273484c085f96b7d995f6f95443a518))
* avoid %% in 1h overview query and auto-retry Neon cold-start 503s in ops proxy ([c38853b](https://github.com/pooowell/open-vinyl/commit/c38853b42812320d2b8c7b83eb9774e81f6fc496))
* Cover Art Archive release-group cover fallback & strip Discogs artist disambiguation numbers ([#4](https://github.com/pooowell/open-vinyl/issues/4)) ([7d35f2b](https://github.com/pooowell/open-vinyl/commit/7d35f2b86f303fd522e084644b7b503703672f20))
* **health:** avoid multi-GB full table COUNT(*) scans on /v1/health ([#7](https://github.com/pooowell/open-vinyl/issues/7)) ([c264463](https://github.com/pooowell/open-vinyl/commit/c26446395ba18af1db2f95d9301741fd511ac97b))
* inline Discogs drop fields, harden Neon pool/503s, and optimize Redis/SQL paths ([50f3f82](https://github.com/pooowell/open-vinyl/commit/50f3f829eaa5922ad05870ed550349834e85b429))
* omit startup statement_timeout options on Neon/PgBouncer pooled connections ([6f834a0](https://github.com/pooowell/open-vinyl/commit/6f834a02ca61d94f84779e2e7100642a09b6569b))
* root app.py entrypoint for Vercel Python build + KV_REST_API_* Upstash env support ([deb74d3](https://github.com/pooowell/open-vinyl/commit/deb74d3bbb15e0f62420bae1b4553d7beccada3f))
* **search:** balance vinyl popularity, exact matches, and LP boost in album ranking ([2336676](https://github.com/pooowell/open-vinyl/commit/2336676744c97154b1f80d1a11754cd047a43706))


### Documentation

* add API comparison & ISRC/Spotify guides and enrich WebAPI JSON-LD ([26afa29](https://github.com/pooowell/open-vinyl/commit/26afa29961c0829bb0414fdf7cc65498d1858117))
* API-only quickstart, CLI page, one per-minute limit ([ae890b0](https://github.com/pooowell/open-vinyl/commit/ae890b0cb0b64c25b07aca1eddbd718136af4128))
* dark by default, trimmed copy, catalog in numbers ([b4c9edc](https://github.com/pooowell/open-vinyl/commit/b4c9edc83d0a54321ad49b6ad1dd3afe580e5080))
* document release-please and Conventional Commits rules in DESIGN.md ([ad3400b](https://github.com/pooowell/open-vinyl/commit/ad3400b7470717cf07c2d73a16bd7c7ff9e29dd8))
* link to API key sign-up and rate limits from the docs home ([a189aab](https://github.com/pooowell/open-vinyl/commit/a189aabbb4127f085c392f92fa0744ff49de9188))
* match the site's framing ([ae7d36e](https://github.com/pooowell/open-vinyl/commit/ae7d36e657c8ba0d977269ba9b8cc21ebc416016))
* **pr:** require real data examples in PR template ([7cf0e3f](https://github.com/pooowell/open-vinyl/commit/7cf0e3f1ee35762864b1903488a39336eae02de4))
* refresh README and add open-source community and security files ([f4ca74a](https://github.com/pooowell/open-vinyl/commit/f4ca74ae350761fa89d98c1abf92b053fa0f5ff6))
* refresh README for directory listings and add MCP server.json ([d46b3cb](https://github.com/pooowell/open-vinyl/commit/d46b3cb8fc3eafc386efd4edfb901bb6ab18b0c6))


### Maintenance

* **release:** prepare v1.0.0 ([0c1c235](https://github.com/pooowell/open-vinyl/commit/0c1c235b0bd485eae653de0955731405848331d2))
