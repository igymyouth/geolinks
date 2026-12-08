import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../lib/cf-env";
import { getGeoHiveBaseUrl, resolveGeoShortlink } from "../../lib/geohive";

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
  if (resolved.source === "geohive") {
    const base = getGeoHiveBaseUrl(env);
    const hitPromise = fetch(`${base}/api/public/links/hit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug: resolved.slug }),
    }).catch(() => {});
    const cfCtx = (locals as { cfContext?: { waitUntil?: (p: Promise<unknown>) => void } })?.cfContext;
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
      "Cache-Control": "public, max-age=60, s-maxage=300",
      "X-GeoLinks-Source": resolved.source,
    },
  });
};
