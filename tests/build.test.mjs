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

    // Middleware CSP and static _headers CSP must stay exactly aligned.
    const middlewareSrc = fs.readFileSync(path.join(ROOT, "src", "middleware.ts"), "utf8");
    const headersCsp = headers.match(/Content-Security-Policy:\s*(.+)/)?.[1]?.trim().replace(/;$/, "");
    const middlewareCspBlock = middlewareSrc.slice(
      middlewareSrc.indexOf("const CSP_POLICY"),
      middlewareSrc.indexOf("].join", middlewareSrc.indexOf("const CSP_POLICY")),
    );
    const middlewareCsp = [...middlewareCspBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]).join("; ");
    assert.ok(headersCsp, "Expected a Content-Security-Policy line in public/_headers");
    assert.equal(
      middlewareCsp.replace(/\s+/g, " "),
      headersCsp.replace(/\s+/g, " "),
      "middleware CSP and public/_headers CSP must stay aligned",
    );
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
  let geoHiveDown = false;
  const hitSlugs = [];
  const persistDir = path.join(ROOT, ".astro", `wrangler-test-${Date.now()}`);

  before(async () => {
    mockServer = http.createServer(async (req, res) => {
      if (geoHiveDown) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end("{}");
        return;
      }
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
        const unsafeTargets = {
          data: "data:text/html,<script>alert(1)</script>",
          vbscript: "vbscript:msgbox(1)",
          file: "file:///etc/passwd",
          ftp: "ftp://example.org/file",
          casejs: "JaVaScRiPt:alert(1)",
          spacejs: "  javascript:alert(1)",
          tabjs: "java\tscript:alert(1)",
          protorel: "//evil.example/phish",
          backslash: "/\\evil.example/phish",
          tabrel: "/\t/evil.example/phish",
        };
        if (slug && slug.startsWith("unsafe-")) {
          const targetUrl = unsafeTargets[slug.slice("unsafe-".length)];
          if (targetUrl) {
            res.end(JSON.stringify({ slug, targetUrl, title: "Unsafe Target" }));
            return;
          }
        }
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "Not found" }));
        return;
      }

      if (reqUrl.pathname === "/api/public/links") {
        const allMockLinks = [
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
            {
              id: "m_blog_xss",
              profile_handle: "global",
              kind: "blog",
              slug: "xss-dispatch",
              short_slug: "mock-short",
              title: "\"><script>alert(9)</script> Dispatch",
              url: "https://i-gymyouth.org/events/outreach",
              summary: "Hostile markup dispatch.",
              body_md: "Safe text.\n\n<script>alert(10)</script>\n\n[bad](javascript:alert(11))",
              category: "Security",
              tags: ["security"],
              author_name: "GeoHive Editor",
              published_at: "2026-12-09T10:00:00Z",
              sort_order: 11,
            },
            {
              id: "m_bio_evil",
              profile_handle: "global",
              kind: "bio",
              short_slug: "unsafe-listed",
              title: "Unsafe Listed Link",
              url: "javascript:alert(12)",
              summary: "Must be dropped at ingestion.",
              category: "Resources & Learning",
              tags: ["canada"],
              is_pinned: false,
              sort_order: 99,
            },
        ];
        // Production GeoHive shape: `links` is the full set; bioLinks and
        // blogPosts are overlapping subsets. Guards the dedupe regression
        // where every item was rendered twice (feed length assertions below).
        res.end(JSON.stringify({
          profile: {
            handle: "global",
            displayName: "I-GYM Field Links",
            eyebrow: "GeoHive Mock Live",
            bio: "Mock GeoHive-backed Linktree & Link Blog.",
            locationLabel: "Global Network",
            websiteUrl: "https://i-gymyouth.org",
          },
          links: allMockLinks,
          bioLinks: allMockLinks.filter((l) => l.kind === "bio"),
          blogPosts: allMockLinks.filter((l) => l.kind === "blog"),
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
    // Unsafe bio links from the feed are dropped at ingestion, never rendered.
    assert.doesNotMatch(html, /Unsafe Listed Link|href="javascript:/i);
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

    // Hostile blog title/body render as inert escaped text, never live markup.
    const xssPerm = await worker.fetch("https://links.i-gymyouth.org/blog/xss-dispatch");
    assert.equal(xssPerm.status, 200);
    const xssHtml = await xssPerm.text();
    assert.match(xssHtml, /Safe text/);
    // Body markup is escaped to text, and the quote-breakout attempt in the
    // title is neutralized by Astro attribute escaping (&quot;) — the raw
    // <script> text remaining inside quoted attribute values is inert.
    assert.doesNotMatch(xssHtml, /<script>alert\(10\)|href="javascript:/i);
    assert.match(xssHtml, /&lt;script&gt;alert\(9\)/);
    assert.match(xssHtml, /data-qr-title="&quot;>/);

    // Unknown blog slugs and chapter boards are real 404s.
    const missingBlog = await worker.fetch("https://links.i-gymyouth.org/blog/does-not-exist");
    assert.equal(missingBlog.status, 404);
    const missingBoard = await worker.fetch("https://links.i-gymyouth.org/c/zzunknown");
    assert.equal(missingBoard.status, 404);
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

    // Parametrized unsafe schemes/forms must never redirect off-origin.
    for (const slug of [
      "unsafe-data",
      "unsafe-vbscript",
      "unsafe-file",
      "unsafe-ftp",
      "unsafe-casejs",
      "unsafe-spacejs",
      "unsafe-tabjs",
      "unsafe-protorel",
      "unsafe-backslash",
      "unsafe-tabrel",
    ]) {
      const unsafeRes = await worker.fetch(`https://links.i-gymyouth.org/s/${slug}`, { redirect: "manual" });
      assert.equal(unsafeRes.status, 404, `${slug} should 404`);
      assert.equal(unsafeRes.headers.get("location"), null, `${slug} should not redirect`);
    }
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

    // QR output is deterministic and long-cached; unsafe targets never QR.
    const second = await worker.fetch("https://links.i-gymyouth.org/qr/mock-short.svg");
    assert.equal(second.status, 200);
    assert.match(second.headers.get("cache-control") || "", /s-maxage=86400/);
    assert.equal(await second.text(), svg);

    const unsafeQr = await worker.fetch("https://links.i-gymyouth.org/qr/unsafe-data.svg");
    assert.equal(unsafeQr.status, 404);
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
    assert.equal(feed.items.length, 2);
  });

  it("falls back to curated defaults when GeoHive is unreachable", async () => {
    geoHiveDown = true;
    try {
      const joinRes = await worker.fetch("https://links.i-gymyouth.org/s/join", { redirect: "manual" });
      assert.equal(joinRes.status, 302);
      assert.equal(joinRes.headers.get("location"), "https://i-gymyouth.org/get-involved");

      const joinQr = await worker.fetch("https://links.i-gymyouth.org/qr/join.svg");
      assert.equal(joinQr.status, 200);
      assert.match(await joinQr.text(), /links\.i-gymyouth\.org\/s\/join/);
    } finally {
      geoHiveDown = false;
    }
  });
});
