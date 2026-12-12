import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../lib/cf-env";
import { fetchGeoHive, getGeoHiveBaseUrl, resolveGeoShortlink } from "../../lib/geohive";

export const prerender = false;

export const GET: APIRoute = async ({ params, url, locals }) => {
  const env = await getRuntimeEnv();
  const rawSlug = params.slug || "";
  const resolved = await resolveGeoShortlink(rawSlug, env);

  if (!resolved) {
    return new Response(`Shortlink "/s/${rawSlug}" not found.`, {
      status: 404,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  }

  // Optional non-blocking aggregate hit counter ping when backed by live GeoHive.
  // Fallback-sourced matches never ping. Fire-and-forget (via waitUntil when
  // available) but bounded by a 2s timeout so a slow upstream cannot pile up.
  if (resolved.source === "geohive") {
    const base = getGeoHiveBaseUrl(env);
    const hitPromise = fetchGeoHive(
      `${base}/api/public/links/hit`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug: resolved.slug }),
        signal: AbortSignal.timeout(2000),
      },
      env,
    ).catch(() => {});
    // locals.cfContext is the Cloudflare ExecutionContext the adapter sets
    // on every request (Runtime interface in @astrojs/cloudflare cf-helpers);
    // declared structurally here since workers-types are not bundled.
    const cfCtx = (locals as { cfContext?: { waitUntil: (p: Promise<unknown>) => void } })?.cfContext;
    if (cfCtx?.waitUntil) {
      cfCtx.waitUntil(hitPromise);
    }
  }

  const location = resolved.targetUrl.startsWith("/")
    ? new URL(resolved.targetUrl, url.origin).toString()
    : resolved.targetUrl;

  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      "Cache-Control": "public, max-age=60, s-maxage=60",
      "X-GeoLinks-Source": resolved.source,
    },
  });
};
