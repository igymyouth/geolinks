# GeoLinks (`igymyouth/geolinks`) — Project TODO

> Maintained at `geolinks/TODO.md` alongside [geohive/TODO.md](../geohive/TODO.md) and [igymweb/TODO.md](../igymweb/TODO.md).

## Handoff Snapshot (2026-12-10)
- **Current State:** Live on `https://links.i-gymyouth.org` (`origin/main` synced 2026-12-11 @ `c56d956`, deployed via CI run `48619423319`, `10/10` tests passing, style lint in CI). Routes: `/`, `/c/[handle]`, `/blog`, `/blog/[slug]`, `/blog/rss.xml`, `/blog/feed.json`, `/s/[slug]`, `/qr/[slug].svg`, `/privacy`, `/404`.
- **Known Gaps / Half-Finished Work:**
  - Optional `GEOHIVE` Service Binding not wired (Worker-to-Worker calls still use HTTPS/DNS).
  - `igymweb` does not yet link to `links.i-gymyouth.org` in nav/footer.
  - Shortlink click analytics are aggregate counters only (no per-visitor data, by design).
- **Recently Completed:** added a Workerd test proving `/s/[slug]` returns `404` (no `Location`) when the GeoHive target resolves to an unsafe scheme (`javascript:`), covering the `resolveSafeTargetUrl()` guardrail end-to-end.
- **Audit High H-4 + cache hardening fixed (local, uncommitted):** `resolveSafeTargetUrl()` relative branch now rejects backslash/control forms (`/\evil.example`, `/<TAB>/evil.example`) and verifies the parsed origin before returning path+query+fragment. Middleware cache keys include only the `tag`/`q` params the blog actually reads — arbitrary query strings no longer bust `caches.default`.
- **Test coverage expansion:** parametrized unsafe-target matrix (data/vbscript/file/ftp/case/space/tab JS, protocol-relative, backslash, tab-relative), unsafe feed link dropped at ingestion, XSS blog title/body inert, unknown `/blog` + `/c` 404s, QR unsafe-404 + determinism + `s-maxage=86400`, GeoHive-down fallback (`/s/join`, `/qr/join.svg`), and exact middleware↔`_headers` CSP equality.
- **Re-audit High H-B fixed (local, uncommitted): feed duplication.** GeoHive's `/api/public/links` returns `links` plus overlapping `bioLinks`/`blogPosts` subsets; ingestion concatenated all three, rendering every item twice in production (mock shape masked it). Ingestion now prefers `links` when present (subsets only as older-shape fallback) and dedupes by id; the mock now returns the production shape and the RSS/JSON assertions guard the count. Remaining from re-audit: fallback resurrection of authoritatively deleted/unsafe-retargeted slugs (High, see AUDIT appendix) plus Mediums (hit-tracking abuse, upstream amplification, CSP inline, empty-board fallback).
- **Recommended Next Steps:** see the two pending items under "Next Steps (Deployment & Edge Polish)" below (Service Binding, then `igymweb` link-out).

## Tooling & CI (2026-12-10)
- [x] Added repo-local zero-dependency style/hygiene lint (`scripts/lint.mjs`) with `npm run lint:style` / `npm run lint` scripts, plus `.editorconfig` + `.prettierrc.json`.
- [x] Wired `npm run lint:style` into [.github/workflows/ci-deploy.yml](.github/workflows/ci-deploy.yml) ahead of `cf-typegen`/`check`/`typecheck`/`build`/`test`.

## Completed Baseline
- [x] Scaffold Astro 7 + `@astrojs/cloudflare` Hybrid SSR Worker (`wrangler.jsonc`, `src/middleware.ts`, `public/_headers`).
- [x] Port I-GYM topographic survey-sheet design tokens, typography (`Fraunces`, `Figtree`, `IBM Plex Mono`), header, IGEO badge, and dual-licensed footer (`src/styles/global.css`, `Nav.astro`, `Footer.astro`).
- [x] Build GeoHive links & shortlink client (`src/lib/geohive.ts`) reading `/api/public/links`, `/api/public/links/resolve`, `/api/public/chapters`, `/api/public/events`, and `/api/public/config` with curated fallback defaults (`src/data/fallback-links.ts`).
- [x] Implement Linktree home (`/`), Chapter Linktree boards (`/c/[handle]`), Geo-Dispatches Link Blog (`/blog`, `/blog/[slug]`), RSS/JSON feeds (`/blog/rss.xml`, `/blog/feed.json`), shortlink resolver (`/s/[slug]`), and deterministic SVG QR generator (`/qr/[slug].svg` + `QrModal.astro`).
- [x] Add privacy policy (`/privacy`), custom `/404`, and Workerd + mock GeoHive integration tests (`tests/build.test.mjs`).

## Next Steps (Deployment & Edge Polish)
- [x] Add `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID` secrets to `igymyouth/geolinks` and bind custom domain `links.i-gymyouth.org` in Cloudflare Workers (live `200 OK` on `/`, `/blog`, `/qr/join.svg`).
- [x] Add [.github/workflows/ci-deploy.yml](.github/workflows/ci-deploy.yml) for `geolinks` (verify `lint:style`, `cf-typegen`, `check`, `typecheck`, `build`, `test`, and deploy on `main`).
- [ ] Wire optional Cloudflare Service Binding (`GEOHIVE`) in `wrangler.jsonc` so production Worker-to-Worker calls skip external TLS overhead.
  - *Touches:* `geolinks/wrangler.jsonc`, `geolinks/src/lib/cf-env.ts`, `geolinks/src/lib/geohive.ts`
- [ ] Update `igymweb` navigation/footer or `igymweb.redirects` once `links.i-gymyouth.org` is live.
  - *Touches:* `igymweb/src/components/Footer.astro`, `igymweb/src/components/Nav.astro` (or GeoHive `igymweb.redirects` config)
