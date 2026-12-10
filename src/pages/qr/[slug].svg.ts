import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../lib/cf-env";
import {
  fetchGeoLinksBundle,
  getPublicSiteOrigin,
  normalizeShortSlug,
  resolveGeoShortlink,
} from "../../lib/geohive";
import { renderQrSvg } from "../../lib/qr";

export const prerender = false;

export const GET: APIRoute = async ({ params, url }) => {
  const env = await getRuntimeEnv();
  const rawSlug = (params.slug || "").trim().toLowerCase();
  const origin = getPublicSiteOrigin(url, env);
  const hostLabel = (() => {
    try {
      return new URL(origin).host;
    } catch {
      return "links.i-gymyouth.org";
    }
  })();

  let targetUrl = "";
  let qrLabel = "";

  if (rawSlug.startsWith("profile-")) {
    const handle = normalizeShortSlug(rawSlug.slice("profile-".length));
    if (handle) {
      const bundle = await fetchGeoLinksBundle(env, { profileHandle: handle });
      const exists =
        handle === "global" ||
        bundle.profile?.handle === handle ||
        bundle.profiles.some((p) => p.handle === handle) ||
        bundle.chapterStats.chapters.some((c) => c.code === handle);
      if (exists) {
        targetUrl = handle === "global" ? `${origin}/` : `${origin}/c/${handle}`;
        qrLabel = handle === "global" ? hostLabel : `${hostLabel}/c/${handle}`;
      }
    }
  } else {
    const resolved = await resolveGeoShortlink(rawSlug, env);
    if (resolved) {
      targetUrl = `${origin}/s/${resolved.slug}`;
      qrLabel = `${hostLabel}/s/${resolved.slug}`;
    }
  }

  if (!targetUrl) {
    return new Response("QR shortlink not found.", {
      status: 404,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  }

  let svg: string;
  try {
    svg = renderQrSvg(targetUrl, { label: qrLabel });
  } catch {
    return new Response("QR generation failed.", {
      status: 500,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  }

  return new Response(svg, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
};
