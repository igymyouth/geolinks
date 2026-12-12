import {
  FALLBACK_LINKS,
  FALLBACK_PROFILES,
  type GeoLinkItem,
  type GeoLinkKind,
  type GeoLinkProfile,
} from "../data/fallback-links";

const DEFAULT_GEOHIVE_BASE = "https://geohive.i-gymyouth.org";
const DEFAULT_SITE_ORIGIN = "https://links.i-gymyouth.org";

export interface GeoHiveChapterSummary {
  code: string;
  name: string;
  flag: string;
  members: number;
}

export interface GeoHiveEventSummary {
  slug: string;
  title: string;
  summary: string;
  startsAt: string;
  chapterCode: string | null;
}

export interface GeoLinksBundle {
  source: "geohive" | "fallback";
  profile: GeoLinkProfile;
  profiles: GeoLinkProfile[];
  bioLinks: GeoLinkItem[];
  blogPosts: GeoLinkItem[];
  allLinks: GeoLinkItem[];
  tags: string[];
  bannerText: string;
  chapterStats: {
    chaptersCount: number;
    membersCount: number;
    chapters: GeoHiveChapterSummary[];
  };
}

export function getGeoHiveBaseUrl(runtimeEnv?: Record<string, unknown>): string {
  const fromRuntime =
    runtimeEnv && typeof runtimeEnv.GEOHIVE_API_BASE === "string"
      ? runtimeEnv.GEOHIVE_API_BASE
      : "";
  const fromProcess =
    typeof process !== "undefined" && typeof process.env?.GEOHIVE_API_BASE === "string"
      ? process.env.GEOHIVE_API_BASE
      : "";
  const raw = (fromRuntime || fromProcess || DEFAULT_GEOHIVE_BASE).trim();
  return raw.replace(/\/+$/, "");
}

export interface GeoHiveServiceBinding {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

/**
 * Worker-to-Worker service binding (`GEOHIVE` -> geohive Worker) when wired
 * in wrangler.jsonc. Only used when the configured base is the production
 * GeoHive origin, so local dev/tests against a mock GeoHive over HTTP are
 * never hijacked by a stray binding.
 */
export function getGeoHiveBinding(
  runtimeEnv?: Record<string, unknown>,
): GeoHiveServiceBinding | null {
  const binding = runtimeEnv?.GEOHIVE as GeoHiveServiceBinding | undefined;
  if (!binding || typeof binding.fetch !== "function") return null;
  try {
    if (new URL(getGeoHiveBaseUrl(runtimeEnv)).origin !== DEFAULT_GEOHIVE_BASE) return null;
  } catch {
    return null;
  }
  return binding;
}

export async function fetchGeoHive(
  url: string,
  init: RequestInit,
  runtimeEnv?: Record<string, unknown>,
): Promise<Response> {
  const binding = getGeoHiveBinding(runtimeEnv);
  if (binding) {
    let urlOriginOk = false;
    try {
      urlOriginOk = new URL(url).origin === new URL(DEFAULT_GEOHIVE_BASE).origin;
    } catch {
      urlOriginOk = false;
    }
    if (urlOriginOk) {
      try {
        return await binding.fetch(new Request(url, init));
      } catch (err) {
        const method = (init.method || "GET").toUpperCase();
        const aborted = (init.signal as AbortSignal | undefined)?.aborted === true;
        // Only idempotent reads fall back to HTTPS, and only on fast errors:
        // an aborted signal would instantly reject the retry, and retrying
        // the non-idempotent hit POST could double-count after a lost response.
        if (aborted || (method !== "GET" && method !== "HEAD")) throw err;
      }
    }
  }
  return fetch(url, init);
}

export function getPublicSiteOrigin(requestUrl?: URL, runtimeEnv?: Record<string, unknown>): string {
  const fromRuntime =
    runtimeEnv && typeof runtimeEnv.SITE_PUBLIC_ORIGIN === "string"
      ? runtimeEnv.SITE_PUBLIC_ORIGIN
      : "";
  const fromProcess =
    typeof process !== "undefined" && typeof process.env?.SITE_PUBLIC_ORIGIN === "string"
      ? process.env.SITE_PUBLIC_ORIGIN
      : "";
  if (fromRuntime.trim()) return fromRuntime.trim().replace(/\/+$/, "");
  if (fromProcess.trim()) return fromProcess.trim().replace(/\/+$/, "");
  if (requestUrl?.origin) return requestUrl.origin;
  return DEFAULT_SITE_ORIGIN;
}

export function resolveSafeTargetUrl(rawUrl: string | null | undefined): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/")) {
    // Relative targets must stay same-origin under browser URL parsing:
    // backslash/control forms like `/\evil.example` or `/<TAB>/evil.example`
    // resolve off-site in browsers, so reject them outright, then verify the
    // parsed origin and return only the path/query/fragment.
    if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) return "";
    try {
      const parsed = new URL(trimmed, "https://links.i-gymyouth.org");
      if (parsed.origin !== "https://links.i-gymyouth.org") return "";
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      return "";
    }
  }
  try {
    const parsed = new URL(trimmed);
    // Reject userinfo (`https://trusted.example@evil.example/`) — a classic
    // phishing shape that must never be treated as the displayed host.
    if (parsed.username || parsed.password) return "";
    // `http:` stays allowed by design: GeoLinks is a Linktree-style hub and
    // some chapter/external targets are published over plain http.
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // Reject invalid or unsafe schemes like javascript:, data:, etc.
  }
  return "";
}

export function normalizeShortSlug(raw: string | null | undefined): string {
  const clean = (raw || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(clean)) return "";
  return clean;
}

export function extractDomain(rawUrl: string): string {
  if (rawUrl.startsWith("/")) return "links.i-gymyouth.org";
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return "link";
  }
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInlineSafeMarkdown(text: string): string {
  const linkPattern = /\[([^\]]{1,120})\]\((https?:\/\/[^\s)]+)\)/g;
  let result = "";
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = linkPattern.exec(text)) !== null) {
    result += escapeHtml(text.slice(lastIndex, match.index));
    const safeHref = resolveSafeTargetUrl(match[2]);
    if (safeHref) {
      result += `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(match[1])}</a>`;
    } else {
      result += escapeHtml(match[0]);
    }
    lastIndex = match.index + match[0].length;
  }
  result += escapeHtml(text.slice(lastIndex));
  return result;
}

export function renderSafeMarkdown(md: string): string {
  const lines = (md || "").replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      blocks.push("</ul>");
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (line.startsWith("- ") || line.startsWith("* ")) {
      if (!inList) {
        blocks.push("<ul>");
        inList = true;
      }
      blocks.push(`<li>${renderInlineSafeMarkdown(line.slice(2))}</li>`);
      continue;
    }
    closeList();
    if (line.startsWith("### ")) {
      blocks.push(`<h4>${renderInlineSafeMarkdown(line.slice(4))}</h4>`);
    } else if (line.startsWith("## ")) {
      blocks.push(`<h3>${renderInlineSafeMarkdown(line.slice(3))}</h3>`);
    } else {
      blocks.push(`<p>${renderInlineSafeMarkdown(line)}</p>`);
    }
  }
  closeList();
  return blocks.join("\n");
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const memCache = new Map<string, CacheEntry<unknown>>();
const MEM_CACHE_MAX_ENTRIES = 200;

function setMemCache(key: string, value: unknown, expiresAt: number): void {
  // Refresh insertion order on overwrite, then evict oldest past the cap so
  // unbounded distinct slugs/handles cannot grow the isolate cache forever.
  if (memCache.has(key)) memCache.delete(key);
  memCache.set(key, { value, expiresAt });
  while (memCache.size > MEM_CACHE_MAX_ENTRIES) {
    const oldest = memCache.keys().next().value;
    if (oldest === undefined) break;
    memCache.delete(oldest);
  }
}

interface FetchJsonResult<T> {
  data: T | null;
  status: number | null;
  // True for transport failures (network/timeout/5xx/auth-or-rate-limit
  // 401/403/429/3xx/invalid JSON). Authoritative answers (404, other 4xx,
  // and well-formed 200s) are not transport failures and must not trigger
  // curated-fallback substitution.
  transportFailed: boolean;
}

async function fetchJsonStatus<T>(
  path: string,
  runtimeEnv?: Record<string, unknown>,
  ttlMs = 30_000,
  options: { negativeTtlMs?: number } = {},
): Promise<FetchJsonResult<T>> {
  const base = getGeoHiveBaseUrl(runtimeEnv);
  const url = `${base}${path}`;
  const now = Date.now();
  // ttlMs === 0 means "fresh": bypass the cache read (and the write below
  // expires immediately), used by the resolve fallback path after an outage.
  const cached = ttlMs > 0 ? memCache.get(url) : undefined;
  if (cached && cached.expiresAt > now) {
    return cached.value as FetchJsonResult<T>;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetchGeoHive(
      url,
      {
        headers: { accept: "application/json" },
        signal: controller.signal,
      },
      runtimeEnv,
    );
    if (!res.ok) {
      const transportFailed =
        res.status >= 500 || res.status === 401 || res.status === 403 || res.status === 429 || (res.status >= 300 && res.status < 400);
      try {
        await res.body?.cancel();
      } catch {
        // Body hygiene only; ignore cancel failures.
      }
      const result: FetchJsonResult<T> = { data: null, status: res.status, transportFailed };
      // Negative-cache authoritative failures (e.g. resolve 404) briefly to
      // bound upstream amplification. Transport failures are deliberately
      // not cached, so recovery/outage fallback stays responsive.
      if (!transportFailed && options.negativeTtlMs) {
        setMemCache(url, result, now + options.negativeTtlMs);
      }
      return result;
    }
    if (res.status === 204) {
      // No Content is an authoritative empty answer, not a transport failure.
      return { data: null, status: res.status, transportFailed: false };
    }
    let data: T;
    try {
      data = (await res.json()) as T;
    } catch {
      return { data: null, status: res.status, transportFailed: true };
    }
    const result: FetchJsonResult<T> = { data, status: res.status, transportFailed: false };
    setMemCache(url, result, now + ttlMs);
    return result;
  } catch {
    return { data: null, status: null, transportFailed: true };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonSafe<T>(
  path: string,
  runtimeEnv?: Record<string, unknown>,
  ttlMs = 30_000,
): Promise<T | null> {
  const result = await fetchJsonStatus<T>(path, runtimeEnv, ttlMs);
  return result.data;
}

function normalizeTagList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((t) => String(t).trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 12);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        return normalizeTagList(JSON.parse(trimmed));
      } catch {
        return [];
      }
    }
    return trimmed
      .split(",")
      .map((s) => s.trim().toLowerCase().slice(0, 50))
      .filter(Boolean)
      .slice(0, 12);
  }
  return [];
}

function normalizeLinkItem(raw: Record<string, unknown>, index: number): GeoLinkItem | null {
  if (!raw || typeof raw !== "object") return null;
  const safeUrl = resolveSafeTargetUrl(String(raw.url ?? ""));
  const title = String(raw.title ?? "").trim();
  if (!safeUrl || !title) return null;

  const rawKind = String(raw.kind ?? "bio").toLowerCase();
  const kind: GeoLinkKind =
    rawKind === "blog" || rawKind === "shortlink" ? rawKind : "bio";

  const shortSlug = normalizeShortSlug(
    String(raw.shortSlug ?? raw.short_slug ?? ""),
  ) || null;
  const rawSlug = String(raw.slug ?? "").trim().toLowerCase();
  const slug = rawSlug && /^[a-z0-9][a-z0-9-]{0,100}$/.test(rawSlug) ? rawSlug : null;

  const rawProfileHandle = String(raw.profileHandle ?? raw.profile_handle ?? "global").trim().toLowerCase();
  const rawChapterCode = raw.chapterCode || raw.chapter_code
    ? String(raw.chapterCode ?? raw.chapter_code).trim().toLowerCase()
    : null;

  return {
    id: String(raw.id ?? `lnk_${index}`),
    profileHandle: /^[a-z0-9][a-z0-9_-]{0,63}$/.test(rawProfileHandle) ? rawProfileHandle : "global",
    kind,
    slug,
    shortSlug,
    title,
    url: safeUrl,
    summary: String(raw.summary ?? "").trim(),
    bodyMd: String(raw.bodyMd ?? raw.body_md ?? "").trim(),
    category: String(raw.category ?? "Resources").trim() || "Resources",
    tags: normalizeTagList(raw.tags ?? raw.tags_json),
    authorName: String(raw.authorName ?? raw.author_name ?? "I-GYM").trim(),
    chapterCode: rawChapterCode && /^[a-z]{2}$/.test(rawChapterCode) ? rawChapterCode : null,
    isPinned: Boolean(raw.isPinned ?? raw.is_pinned),
    publishedAt: String(raw.publishedAt ?? raw.published_at ?? raw.created_at ?? ""),
    sortOrder: Number.isFinite(Number(raw.sortOrder ?? raw.sort_order))
      ? Number(raw.sortOrder ?? raw.sort_order)
      : index * 10,
    badge: typeof raw.badge === "string" && raw.badge.trim() ? raw.badge.trim() : undefined,
  };
}

function normalizeProfile(raw: Record<string, unknown>): GeoLinkProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const handle = String(raw.handle ?? "").trim().toLowerCase();
  const displayName = String(raw.displayName ?? raw.display_name ?? "").trim();
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(handle) || !displayName) return null;
  return {
    handle,
    displayName,
    eyebrow: String(raw.eyebrow ?? "I-GYM Field Links").trim(),
    bio: String(raw.bio ?? "").trim(),
    locationLabel: String(raw.locationLabel ?? raw.location_label ?? "Global Network").trim(),
    chapterCode: raw.chapterCode || raw.chapter_code
      ? String(raw.chapterCode ?? raw.chapter_code).trim().toLowerCase()
      : null,
    websiteUrl: resolveSafeTargetUrl(String(raw.websiteUrl ?? raw.website_url ?? "https://i-gymyouth.org")) || "https://i-gymyouth.org",
  };
}

/**
 * Single source of truth for "does this handle have a board?" — used by
 * both /c/[handle] and /qr/profile-<handle>.svg so the two routes can
 * never disagree (a singleton profile returned for the handle counts,
 * even when profiles[] omits it).
 */
export function isKnownProfileHandle(bundle: GeoLinksBundle, handle: string): boolean {
  return (
    handle === "global" ||
    bundle.profile?.handle === handle ||
    bundle.profiles.some((p) => p.handle === handle) ||
    bundle.chapterStats.chapters.some((c) => c.code === handle)
  );
}

export async function fetchGeoLinksBundle(
  runtimeEnv?: Record<string, unknown>,
  options: { profileHandle?: string; fresh?: boolean } = {},
): Promise<GeoLinksBundle> {
  const handle = (options.profileHandle || "global").trim().toLowerCase() || "global";
  const query = handle !== "global" ? `?profile=${encodeURIComponent(handle)}` : "";

  const [linksResult, chaptersRes, eventsRes, configRes] = await Promise.all([
    fetchJsonStatus<{
      profile?: Record<string, unknown>;
      profiles?: Array<Record<string, unknown>>;
      links?: Array<Record<string, unknown>>;
      bioLinks?: Array<Record<string, unknown>>;
      blogPosts?: Array<Record<string, unknown>>;
    }>(`/api/public/links${query}`, runtimeEnv, options.fresh ? 0 : 30_000),
    fetchJsonSafe<{
      chapters?: Array<{ code?: string; name?: string; flag?: string; members?: number }>;
    }>("/api/public/chapters", runtimeEnv),
    fetchJsonSafe<{
      events?: Array<{ slug?: string; title?: string; summary?: string; starts_at?: string; chapter_code?: string | null }>;
    }>("/api/public/events", runtimeEnv),
    fetchJsonSafe<{
      featureFlags?: { publicBannerText?: string };
    }>("/api/public/config", runtimeEnv),
  ]);

  const linksRes = linksResult.data;
  // A 200 with none of the expected arrays is a malformed shape, not an
  // authoritative empty registry — treat it as a transport failure so the
  // curated fallback remains available for resilience.
  const linksShapeValid =
    !!linksRes &&
    (Array.isArray(linksRes.links) || Array.isArray(linksRes.bioLinks) || Array.isArray(linksRes.blogPosts));
  const linksTransportFailed =
    linksResult.transportFailed || (linksResult.status === 200 && !linksShapeValid);

  const chapters: GeoHiveChapterSummary[] = Array.isArray(chaptersRes?.chapters)
    ? chaptersRes.chapters
        .filter(
          (c) =>
            !!c &&
            typeof c === "object" &&
            typeof c.code === "string" &&
            /^[a-z]{2}$/.test(c.code.trim().toLowerCase()) &&
            typeof c.name === "string",
        )
        .map((c) => ({
          code: String(c.code).trim().toLowerCase(),
          name: String(c.name),
          flag: String(c.flag || ""),
          members: Number(c.members || 0),
        }))
    : [];

  const membersCount = chapters.reduce((sum, c) => sum + c.members, 0);
  const upcomingEvents: GeoHiveEventSummary[] = Array.isArray(eventsRes?.events)
    ? eventsRes.events
        .filter((e) => !!e && typeof e === "object" && typeof e.slug === "string" && typeof e.title === "string")
        .slice(0, 4)
        .map((e) => ({
          slug: String(e.slug),
          title: String(e.title),
          summary: String(e.summary || ""),
          startsAt: String(e.starts_at || ""),
          chapterCode: e.chapter_code ? String(e.chapter_code).toLowerCase() : null,
        }))
    : [];

  const bannerText = (configRes?.featureFlags?.publicBannerText || "").trim();

  let source: "geohive" | "fallback" = "fallback";
  let rawCombinedLinks: Array<Record<string, unknown>> = [];
  if (!linksTransportFailed) {
    // Authoritative GeoHive answer (200 — even with an empty links array —
    // or another non-transport HTTP result): the published registry is
    // empty, so curated fallback links must not be resurrected.
    source = "geohive";
    if (linksRes) {
      // GeoHive's /api/public/links contract: `links` is the full set and
      // bioLinks/blogPosts are overlapping subsets of it. Prefer `links` when
      // present; only combine the subsets for older response shapes.
      rawCombinedLinks = Array.isArray(linksRes.links)
        ? linksRes.links
        : [
            ...(Array.isArray(linksRes.bioLinks) ? linksRes.bioLinks : []),
            ...(Array.isArray(linksRes.blogPosts) ? linksRes.blogPosts : []),
          ];
    }
  }

  const parsedRemoteLinks = rawCombinedLinks
    .map((item, idx) => normalizeLinkItem(item, idx))
    .filter((item): item is GeoLinkItem => item !== null);

  // Belt-and-braces: dedupe by id in case of overlapping arrays. Items with
  // synthetic ids (missing upstream id) dedupe on a content composite so
  // subset-only shapes cannot double-render either.
  const seenLinkKeys = new Set<string>();
  const dedupedRemoteLinks = parsedRemoteLinks.filter((item) => {
    const key = item.id.startsWith("lnk_")
      ? `${item.kind}|${item.slug ?? ""}|${item.shortSlug ?? ""}|${item.url}|${item.title}`
      : item.id;
    if (seenLinkKeys.has(key)) return false;
    seenLinkKeys.add(key);
    return true;
  });

  const allLinks = source === "geohive" ? dedupedRemoteLinks : [...FALLBACK_LINKS];

  // Auto-surface live upcoming GeoHive events into Bio Links when not already pinned manually.
  const baseUrl = getGeoHiveBaseUrl(runtimeEnv);
  if (upcomingEvents.length > 0) {
    const existingUrls = new Set(allLinks.map((l) => l.url));
    const evt = upcomingEvents[0];
    const evtUrl = resolveSafeTargetUrl(`${baseUrl}/events/${encodeURIComponent(evt.slug)}`);
    if (evtUrl && !existingUrls.has(evtUrl)) {
      allLinks.unshift({
        id: `live_evt_${evt.slug}`,
        profileHandle: evt.chapterCode || "global",
        kind: "bio",
        slug: null,
        shortSlug: null,
        title: `Register: ${evt.title}`,
        url: evtUrl,
        summary: evt.summary || "Live upcoming event on GeoHive.",
        bodyMd: "",
        category: "Programs & Events",
        tags: ["events", "live"],
        authorName: "GeoHive Events",
        chapterCode: evt.chapterCode,
        isPinned: true,
        publishedAt: evt.startsAt || new Date().toISOString(),
        sortOrder: 5,
        badge: "Live Event",
      });
    }
  }

  const remoteProfiles: GeoLinkProfile[] = Array.isArray(linksRes?.profiles)
    ? linksRes.profiles
        .map((p) => normalizeProfile(p))
        .filter((p): p is GeoLinkProfile => p !== null)
    : [];

  const profileFromLinksRes = linksRes?.profile ? normalizeProfile(linksRes.profile) : null;
  // Profiles fall back to curated defaults only on transport failure of the
  // links fetch — a present-but-empty authoritative profiles array stays empty.
  const profiles = linksTransportFailed ? FALLBACK_PROFILES : remoteProfiles;

  let activeProfile =
    (profileFromLinksRes && profileFromLinksRes.handle === handle ? profileFromLinksRes : null) ||
    profiles.find((p) => p.handle === handle) ||
    null;

  if (!activeProfile) {
    const matchedChapter = chapters.find((c) => c.code === handle);
    if (matchedChapter) {
      const chapterWebsiteUrl =
        resolveSafeTargetUrl(
          /^[a-z]{2}$/.test(matchedChapter.code)
            ? `https://i-gymyouth.org/${matchedChapter.code}`
            : "https://i-gymyouth.org",
        ) || "https://i-gymyouth.org";
      activeProfile = {
        handle: matchedChapter.code,
        displayName: `I-GYM ${matchedChapter.name}`,
        eyebrow: `${matchedChapter.name} Chapter · Field Links`,
        bio: `Official chapter links, outreach dispatches, and resources from I-GYM ${matchedChapter.name}.`,
        locationLabel: `${matchedChapter.name} · ${matchedChapter.members} members`,
        chapterCode: matchedChapter.code,
        websiteUrl: chapterWebsiteUrl,
      };
    } else if (handle === "global" && source === "geohive") {
      // Authoritative-empty: render a generic global profile instead of the
      // curated fallback bio while claiming GeoHive-Live provenance.
      activeProfile = {
        handle: "global",
        displayName: "I-GYM Field Links",
        eyebrow: "GeoHive",
        bio: "",
        locationLabel: "Global Network",
        chapterCode: null,
        websiteUrl: "https://i-gymyouth.org",
      };
    } else {
      activeProfile = FALLBACK_PROFILES[0];
    }
  }

  const scopedLinks =
    handle === "global"
      ? allLinks
      : allLinks.filter(
          (l) => l.profileHandle === handle || l.chapterCode === handle,
        );

  // Non-global boards with zero scoped links stay empty (explicit empty
  // state in the UI) — never fall back to the global/all-links list.
  const bioLinks = scopedLinks
    .filter((l) => l.kind === "bio")
    .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || a.sortOrder - b.sortOrder);

  const blogPosts = allLinks
    .filter((l) => l.kind === "blog" && (handle === "global" || l.profileHandle === handle || l.chapterCode === handle))
    .sort(
      (a, b) =>
        (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0) || a.sortOrder - b.sortOrder,
    );

  const tagSet = new Set<string>();
  for (const post of blogPosts) {
    for (const tag of post.tags) tagSet.add(tag);
  }

  return {
    source,
    profile: activeProfile,
    profiles,
    bioLinks,
    blogPosts,
    allLinks,
    tags: Array.from(tagSet).sort(),
    bannerText,
    chapterStats: {
      chaptersCount: chapters.length,
      membersCount,
      chapters,
    },
  };
}

export async function resolveGeoShortlink(
  rawSlug: string,
  runtimeEnv?: Record<string, unknown>,
): Promise<{ slug: string; targetUrl: string; title: string; source: "geohive" | "fallback" } | null> {
  const slug = normalizeShortSlug(rawSlug);
  if (!slug) return null;

  const remote = await fetchJsonStatus<{
    slug?: string;
    targetUrl?: string;
    url?: string;
    title?: string;
  }>(`/api/public/links/resolve?slug=${encodeURIComponent(slug)}`, runtimeEnv, 15_000, {
    negativeTtlMs: 10_000,
  });

  if (!remote.transportFailed) {
    // Authoritative GeoHive answer: a 404 (deleted/unknown slug) or a 200
    // with an unsafe target must not resurrect curated fallbacks.
    if (remote.status === 404) return null;
    const rawTarget = remote.data?.targetUrl ?? remote.data?.url;
    if (typeof rawTarget === "string" && rawTarget) {
      const targetUrl = resolveSafeTargetUrl(rawTarget);
      if (!targetUrl) return null;
      return {
        slug,
        targetUrl,
        title: String(remote.data?.title || slug),
        source: "geohive",
      };
    }
    // Malformed 200 (no target field at all): treat like a transport
    // failure and fall through to the outage-resilience path below.
  }

  // Transport failure only (network/timeout/5xx/invalid JSON): curated
  // fallback bundle + FALLBACK_LINKS are allowed for outage resilience.
  const bundle = await fetchGeoLinksBundle(runtimeEnv, { fresh: true });
  const bundleMatch = bundle.allLinks.find((l) => l.shortSlug === slug);
  if (bundleMatch) {
    const safeTarget = resolveSafeTargetUrl(bundleMatch.url);
    if (!safeTarget) return null;
    return {
      slug,
      targetUrl: safeTarget,
      title: bundleMatch.title,
      // Bundle-sourced matches keep the bundle's source; fallback-bundle
      // matches stay "fallback" so no hit ping is sent (see /s/[slug]).
      source: bundle.source,
    };
  }

  // Cross-endpoint guard: if the bundle itself answered authoritatively
  // (source "geohive", possibly empty), curated fallbacks stay buried even
  // though the resolve call failed at transport level.
  if (bundle.source !== "fallback") return null;

  const fallbackMatch = FALLBACK_LINKS.find((l) => l.shortSlug === slug);
  if (!fallbackMatch) return null;
  const safeFallbackTarget = resolveSafeTargetUrl(fallbackMatch.url);
  if (!safeFallbackTarget) return null;

  return {
    slug,
    targetUrl: safeFallbackTarget,
    title: fallbackMatch.title,
    source: "fallback",
  };
}
