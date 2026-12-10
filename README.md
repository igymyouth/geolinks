# GeoLinks (`igymyouth/geolinks`)

Official **Linktree-style Field Links hub**, **Geo-Dispatches Link Blog**, **Shortlink Resolver**, and **Survey-Sheet SVG QR Generator** for the **International Geoscience Youth Movement (I-GYM)** — styled in `igymweb`'s topographic survey-sheet design system and backed by **GeoHive**.

- **Target Origin:** `https://links.i-gymyouth.org` (Cloudflare Workers Hybrid SSR + Static `ASSETS`)
- **Backend Hub:** [GeoHive](https://geohive.i-gymyouth.org) (`igymyouth/geohive`)

## Features & Routes

- **`/` (Linktree Clone):** Grouped I-GYM bio links (`Start Here`, `Programs & Events`, `Resources & Learning`, `Community & Channels`), live GeoHive chapter/event enrichment, client-side quick filter, 1-click shortlink copy, and interactive Survey QR `<dialog>`.
- **`/blog` & `/blog/[slug]` (Link Blog):** Annotated Earth science dispatches, chapter project highlights, tag & search filters, and permalinks with inline print/poster QR cards.
- **`/blog/rss.xml` & `/blog/feed.json`:** Standard RSS 2.0 and JSON Feed 1.1 syndication feeds.
- **`/c/[handle]`:** Per-chapter and custom profile Linktree boards (e.g., `/c/ca`, `/c/in`), pulling chapter metadata from GeoHive `/api/public/chapters` + `/api/public/links?profile=<handle>`. Boards with no scoped links render an explicit empty state (never the global list), and malformed handles `404` without an upstream fetch.
- **`/s/[slug]`:** Safe `302` shortlink redirect resolver calling GeoHive `GET /api/public/links/resolve?slug=...` (with a non-blocking, 2s-timeout aggregate hit counter ping for GeoHive-sourced targets only). Curated local fallback applies **only on transport failure** (network/timeout/5xx/invalid JSON); authoritative GeoHive answers — a resolve `404`, an unsafe target, or an empty links array — never fall back.
- **`/qr/[slug].svg`:** Pure-TS SVG QR code endpoint (`qrcode`) styled in I-GYM espresso ink (`#2B1D12`) on warm survey paper (`#FFFBF3`) with `#B04E17` border, strictly gated to registered shortlinks and `profile-<handle>` boards to prevent open-QR-relay abuse. Responses carry `Content-Security-Policy: default-src 'none'; sandbox` and are edge-cached for one hour (`s-maxage=3600`).
- **`/privacy` & `/404`:** Prerendered Privacy Policy and survey-sheet 404 fallback (`dist/client/404.html`).

## Project Structure

```text
geolinks/
├── .github/workflows/
│   └── ci-deploy.yml     # Verify (cf-typegen, check, typecheck, build, test) & CF Worker deploy on main
├── public/
│   ├── _headers          # CSP, security headers & SVG cache policy
│   ├── favicon.svg
│   └── topo-lines.svg
├── src/
│   ├── components/       # Nav.astro, Footer.astro, QrModal.astro
│   ├── data/             # fallback-links.ts (curated defaults, used only on GeoHive transport failure)
│   ├── layouts/          # Layout.astro
│   ├── lib/              # cf-env.ts, geohive.ts, qr.ts
│   ├── media/            # Shared I-GYM & IGEO logos
│   ├── pages/
│   │   ├── index.astro
│   │   ├── blog/         # index.astro, [slug].astro, rss.xml.ts, feed.json.ts
│   │   ├── c/[handle].astro
│   │   ├── s/[slug].ts
│   │   ├── qr/[slug].svg.ts
│   │   ├── privacy.astro
│   │   └── 404.astro
│   ├── styles/global.css # I-GYM survey-sheet design tokens
│   └── middleware.ts     # Security headers, CSP & caches.default edge caching
├── tests/build.test.mjs  # Asset checks + Workerd SSR & mock GeoHive integration suite
├── astro.config.mjs
├── wrangler.jsonc
└── package.json
```

## Local Development & Verification

```bash
npm install
npm run lint:style
npm run cf-typegen
npm run check
npm run typecheck
npm run build
npm test
npm run preview
```

CI ([.github/workflows/ci-deploy.yml](.github/workflows/ci-deploy.yml)) runs `lint:style`, `cf-typegen`, `check`, `typecheck`, `build`, and `test` on every push and pull request.

## License

Dual-licensed identically to `igymweb`: **GPL-3.0-only** for source code ([LICENSE-CODE](./LICENSE-CODE)) and **CC BY-SA 4.0** for content and media ([LICENSE-CONTENT](./LICENSE-CONTENT)).
