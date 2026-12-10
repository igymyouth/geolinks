import { defineMiddleware } from "astro:middleware";

const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://cdn.jsdelivr.net https://geohive.i-gymyouth.org",
  "connect-src 'self' https://cloudflareinsights.com",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

function getWorkersDefaultCache(): Cache | undefined {
  if (typeof caches === "undefined") return undefined;
  return (caches as unknown as { default?: Cache }).default;
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url } = context;
  const cleanPath = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const isStaticAsset = /\.[a-z0-9]{2,8}$/i.test(cleanPath) && !cleanPath.endsWith(".svg") && !cleanPath.endsWith(".xml") && !cleanPath.endsWith(".json");

  const cache = request.method === "GET" && !isStaticAsset ? getWorkersDefaultCache() : undefined;
  // Cache keys include the blog tag/q params only on /blog paths (the only
  // pages that read them), normalized like the blog page (trim + lowercase);
  // arbitrary query strings elsewhere must not bust caches.default.
  const isBlogPath = cleanPath === "/blog" || cleanPath.startsWith("/blog/");
  const cacheSearch = new URLSearchParams();
  if (isBlogPath) {
    for (const key of ["tag", "q"]) {
      const value = (url.searchParams.get(key) || "").trim().toLowerCase().slice(0, 100);
      if (value) cacheSearch.set(key, value);
    }
  }
  const cacheQuery = cacheSearch.toString();
  const cacheKey = cache
    ? new Request(`${url.origin}${cleanPath}${cacheQuery ? `?${cacheQuery}` : ""}`, { method: "GET" })
    : null;

  if (cache && cacheKey) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const hitHeaders = new Headers(cached.headers);
        hitHeaders.set("X-Edge-Cache", "HIT");
        return new Response(cached.body, {
          status: cached.status,
          statusText: cached.statusText,
          headers: hitHeaders,
        });
      }
    } catch {
      // Ignore cache lookup errors in local/non-CF environments
    }
  }

  const response = await next();
  const headers = new Headers(response.headers);

  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  headers.set("X-Frame-Options", "SAMEORIGIN");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

  const contentType = headers.get("content-type") || "";
  if (contentType.includes("text/html")) {
    if (!headers.has("Content-Security-Policy")) {
      headers.set("Content-Security-Policy", CSP_POLICY);
    }
    if (!headers.has("Cache-Control")) {
      headers.set("Cache-Control", "no-cache");
    }
  }

  const cacheControl = headers.get("cache-control") || "";
  const isCacheable =
    Boolean(cache && cacheKey) &&
    response.status === 200 &&
    cacheControl.includes("s-maxage=");

  if (isCacheable && cache && cacheKey) {
    headers.set("X-Edge-Cache", "MISS");
    const finalResponse = new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
    try {
      await cache.put(cacheKey, finalResponse.clone());
    } catch {
      // Ignore cache write errors in local/non-CF environments
    }
    return finalResponse;
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
