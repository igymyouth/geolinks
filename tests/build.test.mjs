import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { unstable_startWorker } from "wrangler";

const ROOT = process.cwd();

describe("GeoLinks Project Structure & Built Assets", () => {
  it("has valid wrangler.jsonc and security headers", () => {
    const wrangler = JSON.parse(fs.readFileSync(path.join(ROOT, "wrangler.jsonc"), "utf8"));
    assert.equal(wrangler.name, "geolinks");
    assert.equal(wrangler.assets?.binding, "ASSETS");

    const headers = fs.readFileSync(path.join(ROOT, "public", "_headers"), "utf8");
    assert.match(headers, /X-Content-Type-Options:\s*nosniff/);
    assert.match(headers, /https:\/\/geohive\.i-gymyouth\.org/);
  });

  it("produces built worker output and prerendered privacy + 404 HTML", () => {
    assert.ok(fs.existsSync(path.join(ROOT, "dist", "server", "wrangler.json")));
    assert.ok(fs.existsSync(path.join(ROOT, "dist", "client", "404.html")));
    assert.ok(fs.existsSync(path.join(ROOT, "dist", "client", "privacy", "index.html")));

    const privacyHtml = fs.readFileSync(path.join(ROOT, "dist", "client", "privacy", "index.html"), "utf8");
    assert.doesNotMatch(privacyHtml, /\w<a\b/);
    assert.match(privacyHtml, /igymyouth@gmail\.com/);
  });
});

describe("GeoLinks Workerd SSR & Shortlink / QR Integration", () => {
  let mockServer;
  let mockPort = 0;
  let worker;
  const hitSlugs = [];
  const persistDir = path.join(ROOT, ".astro", `wrangler-test-${Date.now()}`);

  before(async () => {
    mockServer = http.createServer(async (req, res) => {
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");

      if (reqUrl.pathname === "/api/public/links/hit" && req.method === "POST") {
        let body = "";
        for await (const chunk of req) body += chunk;
        try {
          const parsed = JSON.parse(body);
          if (parsed.slug) hitSlugs.push(parsed.slug);
        } catch {
          // ignore
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      res.writeHead(200, { "content-type": "application/json" });
      if (reqUrl.pathname === "/api/public/links/resolve") {
        const slug = reqUrl.searchParams.get("slug");
        if (slug === "mock-short") {
          res.end(JSON.stringify({
            slug: "mock-short",
            targetUrl: "https://i-gymyouth.org/ca",
            title: "Mock Canadian Atlas",
          }));
          return;
        }
        if (slug === "evil-short") {
          res.end(JSON.stringify({
            slug: "evil-short",
            targetUrl: "javascript:alert(1)",
            title: "Unsafe Target",
          }));
          return;
        }
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "Not found" }));
        return;
      }

      if (reqUrl.pathname === "/api/public/links") {
        res.end(JSON.stringify({
          profile: {
            handle: "global",
            displayName: "I-GYM Field Links",
            eyebrow: "GeoHive Mock Live",
            bio: "Mock GeoHive-backed Linktree & Link Blog.",
            locationLabel: "Global Network",
            websiteUrl: "https://i-gymyouth.org",
          },
          links: [
            {
              id: "m_bio_1",
              profile_handle: "global",
              kind: "bio",
              short_slug: "mock-short",
              title: "Explore Canadian Geological Sites",
              url: "https://i-gymyouth.org/ca",
              summary: "Mock bio link backed by GeoHive.",
              category: "Resources & Learning",
              tags: ["canada", "atlas"],
              is_pinned: true,
              sort_order: 1,
            },
            {
              id: "m_blog_1",
              profile_handle: "global",
              kind: "blog",
              slug: "mock-dispatch",
              short_slug: "mock-short",
              title: "Mock Field Dispatch from GeoHive",
              url: "https://i-gymyouth.org/events/outreach",
              summary: "Annotated Earth science link dispatch.",
              body_md: "Read more at [I-GYM Outreach](https://i-gymyouth.org/events/outreach).",
              category: "Outreach",
              tags: ["outreach", "fieldwork"],
              author_name: "GeoHive Editor",
              published_at: "2026-12-08T10:00:00Z",
              sort_order: 10,
            },
          ],
        }));
        return;
      }

      if (reqUrl.pathname === "/api/public/chapters") {
        res.end(JSON.stringify({
          chapters: [
            { code: "ca", name: "Canada", flag: "🇨🇦", members: 4 },
            { code: "in", name: "India", flag: "🇮🇳", members: 12 },
          ],
        }));
        return;
      }

      if (reqUrl.pathname === "/api/public/events") {
        res.end(JSON.stringify({ events: [] }));
        return;
      }

      if (reqUrl.pathname === "/api/public/config") {
        res.end(JSON.stringify({ featureFlags: {}, configs: {} }));
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ error: "Unknown mock route" }));
    });

    await new Promise((resolve) => {
      mockServer.listen(0, "127.0.0.1", () => {
        const addr = mockServer.address();
        mockPort = typeof addr === "object" && addr ? addr.port : 0;
        resolve();
      });
    });

    worker = await unstable_startWorker({
      config: path.join(ROOT, "dist", "server", "wrangler.json"),
      entrypoint: path.join(ROOT, "dist", "server", "entry.mjs"),
      envFiles: [],
      bindings: {
        GEOHIVE_API_BASE: { type: "plain_text", value: `http://127.0.0.1:${mockPort}` },
        SITE_PUBLIC_ORIGIN: { type: "plain_text", value: "https://links.i-gymyouth.org" },
      },
      dev: { logLevel: "error", persist: persistDir },
    });
    await worker.ready;
  });

  after(async () => {
    if (worker) await worker.dispose();
    if (mockServer) await new Promise((resolve) => mockServer.close(() => resolve()));
    fs.rmSync(persistDir, { recursive: true, force: true });
  });

  it("renders Linktree home backed by GeoHive with security headers", async () => {
    const res = await worker.fetch("https://links.i-gymyouth.org/");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    const html = await res.text();
    assert.match(html, /Explore Canadian Geological Sites/);
    assert.match(html, /GeoHive Live/);
    assert.match(html, /\/s\/mock-short/);
  });

  it("renders Link Blog stream, tag filter, and permalink", async () => {
    const res = await worker.fetch("https://links.i-gymyouth.org/blog?tag=outreach");
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Mock Field Dispatch from GeoHive/);

    const perm = await worker.fetch("https://links.i-gymyouth.org/blog/mock-dispatch");
    assert.equal(perm.status, 200);
    const permHtml = await perm.text();
    assert.match(permHtml, /\/qr\/mock-short\.svg/);
  });

  it("renders chapter Linktree board at /c/ca", async () => {
    const res = await worker.fetch("https://links.i-gymyouth.org/c/ca");
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /I-GYM Canada/);
  });

  it("resolves shortlink /s/mock-short to 302 and rejects unknown slugs", async () => {
    const res = await worker.fetch("https://links.i-gymyouth.org/s/mock-short", { redirect: "manual" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "https://i-gymyouth.org/ca");
    // Allow non-blocking hit ping to settle.
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(hitSlugs.includes("mock-short"));

    const missing = await worker.fetch("https://links.i-gymyouth.org/s/does-not-exist", { redirect: "manual" });
    assert.equal(missing.status, 404);
  });

  it("rejects unsafe shortlink targets instead of redirecting", async () => {
    const res = await worker.fetch("https://links.i-gymyouth.org/s/evil-short", { redirect: "manual" });
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("location"), null);
  });

  it("generates SVG QR codes for valid shortlinks and blocks arbitrary slugs", async () => {
    const res = await worker.fetch("https://links.i-gymyouth.org/qr/mock-short.svg");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") || "", /image\/svg\+xml/);
    const svg = await res.text();
    assert.match(svg, /<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(svg, /links\.i-gymyouth\.org\/s\/mock-short/);

    const blocked = await worker.fetch("https://links.i-gymyouth.org/qr/not-registered.svg");
    assert.equal(blocked.status, 404);
  });

  it("serves RSS and JSON Feed for the Link Blog", async () => {
    const rss = await worker.fetch("https://links.i-gymyouth.org/blog/rss.xml");
    assert.equal(rss.status, 200);
    assert.match(rss.headers.get("content-type") || "", /rss\+xml/);
    assert.match(await rss.text(), /Mock Field Dispatch from GeoHive/);

    const jsonRes = await worker.fetch("https://links.i-gymyouth.org/blog/feed.json");
    assert.equal(jsonRes.status, 200);
    const feed = await jsonRes.json();
    assert.equal(feed.version, "https://jsonfeed.org/version/1.1");
    assert.equal(feed.items.length, 1);
  });
});
