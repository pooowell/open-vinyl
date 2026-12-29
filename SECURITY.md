# Security Policy

## Supported Versions

Open Vinyl is continuously deployed from `main`. Security fixes are applied to the latest release on `main`.

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, pull requests, or Discussions.**

Instead, please report them privately using one of these channels:

1. **GitHub Private Vulnerability Reporting (preferred):** Use the **"Report a vulnerability"** button in the [Security tab](https://github.com/pooowell/open-vinyl/security/advisories/new) of this repository.
2. **Email:** Send details to **`hello@openvinyl.dev`** with the subject line `[Security] <short summary>`.

Please include:

- A clear description of the vulnerability and potential impact
- Affected endpoint, MCP tool, CLI command, or file path
- Minimal steps to reproduce (or a proof-of-concept request)

We aim to acknowledge reports within **3 business days** and coordinate a fix and disclosure timeline with you.

## Scope

### In scope
- Authentication or authorization bypasses (e.g., `/v1/admin/*`, API key verification, rate-limit bypasses)
- SQL injection, command injection, SSRF, DNS rebinding, or denial-of-service bugs in `src/openvinyl/`
- Accidental credential exposure or supply-chain issues in CI/release workflows

### Out of scope
- Public CC0 catalog data returned by `/v1/*` and `/mcp` endpoints (this data is intentionally public)
- Automated volumetric scraping/load testing against `api.openvinyl.dev`
- Third-party sites linked in catalog data (such as Cover Art Archive, Discogs, MusicBrainz, or Spotify)
- Missing optional security headers that do not demonstrate a concrete exploit on a read-only JSON API
