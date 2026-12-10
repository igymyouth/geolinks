# GeoLinks (`igymyouth/geolinks`) — Project TODO

> Maintained at `geolinks/TODO.md` alongside [geohive/TODO.md](../geohive/TODO.md) and [igymweb/TODO.md](../igymweb/TODO.md).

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
