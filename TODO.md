# GeoLinks (`igymyouth/geolinks`) — Project TODO

> Maintained at `geolinks/TODO.md` alongside [geohive/TODO.md](../geohive/TODO.md) and [igymweb/TODO.md](../igymweb/TODO.md).

## Completed Baseline
- [x] Scaffold Astro 7 + `@astrojs/cloudflare` Hybrid SSR Worker (`wrangler.jsonc`, `src/middleware.ts`, `public/_headers`).
- [x] Port I-GYM topographic survey-sheet design tokens, typography (`Fraunces`, `Figtree`, `IBM Plex Mono`), header, IGEO badge, and dual-licensed footer (`src/styles/global.css`, `Nav.astro`, `Footer.astro`).
- [x] Build GeoHive links & shortlink client (`src/lib/geohive.ts`) reading `/api/public/links`, `/api/public/links/resolve`, `/api/public/chapters`, `/api/public/events`, and `/api/public/config` with curated fallback defaults (`src/data/fallback-links.ts`).
- [x] Implement Linktree home (`/`), Chapter Linktree boards (`/c/[handle]`), Geo-Dispatches Link Blog (`/blog`, `/blog/[slug]`), RSS/JSON feeds (`/blog/rss.xml`, `/blog/feed.json`), shortlink resolver (`/s/[slug]`), and deterministic SVG QR generator (`/qr/[slug].svg` + `QrModal.astro`).
- [x] Add privacy policy (`/privacy`), custom `/404`, and Workerd + mock GeoHive integration tests (`tests/build.test.mjs`).

## Next Steps (Deployment & Edge Polish)
- [x] Add `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID` secrets to `igymyouth/geolinks` and bind custom domain `links.i-gymyouth.org` in Cloudflare Workers (live `200 OK` on `/`, `/blog`, `/qr/join.svg`).
- [x] Add [.github/workflows/ci-deploy.yml](.github/workflows/ci-deploy.yml) for `geolinks` (verify `cf-typegen`, `check`, `typecheck`, `build`, `test`, and deploy on `main`).
- [ ] Wire optional Cloudflare Service Binding (`GEOHIVE`) in `wrangler.jsonc` so production Worker-to-Worker calls skip external TLS overhead.
- [ ] Update `igymweb` navigation/footer or `igymweb.redirects` once `links.i-gymyouth.org` is live.
