# `geolinks` (`igymyouth/geolinks`) — Agent Execution Standards

> Quick reference for standalone checkouts. The canonical multi-repo guide is the workspace root `AGENTS.md`.

## Quick Reference
- **Purpose:** I-GYM links hub (`https://links.i-gymyouth.org`) — Linktree, chapter boards, link blog (RSS/JSON), shortlinks (`/s/[slug]`), SVG QR (`/qr/[slug].svg`), reading GeoHive `/api/public/links*`.
- **Stack:** Astro 7 (`output: "server"`) + `@astrojs/cloudflare`, TypeScript strict, Wrangler 4, Node 24, `qrcode`.
- **Key layout:** `src/lib/geohive.ts` (public API client + `resolveSafeTargetUrl()`), `src/pages/` (routes listed above), `tests/build.test.mjs` (Workerd + mock GeoHive).
- **Commands:** `npm ci` → `npm run cf-typegen` → `npm run lint` → `npm run build` → `npm test`; dev: `npm run dev`; Workerd preview: `npm run preview`.
- **Style:** 2 spaces, double quotes, semicolons, 100 cols; `PascalCase.astro` components, `kebab-case.ts` libs; survey-sheet design tokens.
- **Tests:** one command (`npm test`) after a build; SSR/shortlink/QR suite against a mock GeoHive server. All checks must pass before finishing.
- **Never:** add dependencies without asking, rewrite working code for style, delete/skip tests, commit secrets, redirect to unvalidated URLs, serve arbitrary QR targets, or deploy without approval.

## Mandatory End-of-Turn Documentation & Commit Rule
**Documentation sync is mandatory — every turn, no exceptions (root `AGENTS.md` §4.5).** A turn that leaves `TODO.md`/`README.md`/`../PROJECT_CONTEXT.md`/`../EXPANSION_CONTEXT.md` current-state stale (SHAs, ahead/push counts, test counts, deployed state) is incomplete; fix it in the same turn and commit with the code. Only exception: a purely read-only Q&A turn with no changes and no new verified state.
Before finishing **any** turn in `geolinks`:
1. **Update Tracking & Context Docs:**
   - Update `TODO.md` (`geolinks/TODO.md`) for any completed, added, or revised tasks.
   - Update `README.md` (`geolinks/README.md`) if routes, bindings, env vars, or commands changed.
   - Update `../PROJECT_CONTEXT.md` and `../EXPANSION_CONTEXT.md` (when present in the parent workspace) with verified commit SHAs and architectural notes.
   - Update `../geohive/TODO.md` if changes affect GeoHive `/api/public/links*` contracts or QR/shortlink schemas.
2. **Legal & Compliance Sync:**
   - Any change to shortlink click analytics, cookies, embeds, or data collection must update `src/pages/privacy.astro` (and `../geohive/src/pages/privacy.astro` + `terms.astro` if cross-site data flow changes).
3. **Commit Every Turn's Repo Changes:**
   - Always stage and commit all intended changes in `geolinks` before ending the turn and report the commit SHA.
   - Run `npm run cf-typegen`, `npm run check`, `npm run typecheck`, `npm run build`, and `npm test` before committing code/config changes.
   - Never commit `.dev.vars` or `.env`, and do **not** `git push` unless explicitly asked.

## `geolinks`-Specific Guardrails
- Keep `resolveSafeTargetUrl()` enforced on every external link and `/s/[slug]` redirect (never allow `javascript:`, `data:`, or unvalidated protocols).
- Keep `/qr/[slug].svg` restricted to registered shortlinks and known `profile-<handle>` boards (never act as an open arbitrary-URL QR relay).
- Preserve dual licensing (`GPL-3.0-only` source code + `CC BY-SA 4.0` content/media).
