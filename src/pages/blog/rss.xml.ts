import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../lib/cf-env";
import { escapeHtml, fetchGeoLinksBundle, getPublicSiteOrigin } from "../../lib/geohive";

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  const origin = getPublicSiteOrigin(url, env);
  const bundle = await fetchGeoLinksBundle(env);

  const itemsXml = bundle.blogPosts
    .map((post) => {
      const link = post.slug ? `${origin}/blog/${post.slug}` : post.url;
      const pubDate = new Date(post.publishedAt).toUTCString();
      return [
        "    <item>",
        `      <title>${escapeHtml(post.title)}</title>`,
        `      <link>${escapeHtml(link)}</link>`,
        `      <guid isPermaLink="true">${escapeHtml(link)}</guid>`,
        `      <pubDate>${escapeHtml(pubDate)}</pubDate>`,
        `      <description>${escapeHtml(post.summary || post.bodyMd)}</description>`,
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    "  <channel>",
    "    <title>GeoLinks · I-GYM Geo-Dispatches</title>",
    `    <link>${escapeHtml(`${origin}/blog`)}</link>`,
    "    <description>Curated Earth science links and chapter dispatches from the International Geoscience Youth Movement.</description>",
    "    <language>en</language>",
    itemsXml,
    "  </channel>",
    "</rss>",
  ].join("\n");

  return new Response(xml, {
    headers: {
      "content-type": "application/rss+xml; charset=utf-8",
      "cache-control": "public, max-age=120, s-maxage=300, stale-while-revalidate=600",
    },
  });
};
