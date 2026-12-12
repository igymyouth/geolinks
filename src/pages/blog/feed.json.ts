import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../lib/cf-env";
import { fetchGeoLinksBundle, getPublicSiteOrigin, resolveSafeTargetUrl } from "../../lib/geohive";

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  const origin = getPublicSiteOrigin(url, env);
  const bundle = await fetchGeoLinksBundle(env);

  const feed = {
    version: "https://jsonfeed.org/version/1.1",
    title: "GeoLinks · I-GYM Geo-Dispatches",
    home_page_url: `${origin}/blog`,
    feed_url: `${origin}/blog/feed.json`,
    description:
      "Curated Earth science links, chapter dispatches, and shortlinks backed by I-GYM GeoHive.",
    items: bundle.blogPosts.map((post) => {
      const externalUrl = resolveSafeTargetUrl(post.url);
      const parsedDate = new Date(post.publishedAt);
      return {
        id: post.id,
        url: post.slug
          ? `${origin}/blog/${post.slug}`
          : externalUrl.startsWith("/")
            ? `${origin}${externalUrl}`
            : externalUrl || `${origin}/blog`,
        ...(externalUrl
          ? { external_url: externalUrl.startsWith("/") ? `${origin}${externalUrl}` : externalUrl }
          : {}),
        title: post.title,
        summary: post.summary,
        content_text: post.bodyMd || post.summary,
        ...(!Number.isNaN(parsedDate.getTime()) ? { date_published: parsedDate.toISOString() } : {}),
        authors: post.authorName ? [{ name: post.authorName }] : undefined,
        tags: post.tags,
      };
    }),
  };

  return Response.json(feed, {
    headers: {
      "content-type": "application/feed+json; charset=utf-8",
      "cache-control": "public, max-age=120, s-maxage=300, stale-while-revalidate=600",
    },
  });
};
