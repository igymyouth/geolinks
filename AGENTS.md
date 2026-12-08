# `geolinks` (`igymyouth/geolinks`) — Agent Execution Standards

## Mandatory End-of-Turn Documentation & Commit Rule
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
