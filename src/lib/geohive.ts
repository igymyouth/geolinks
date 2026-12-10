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
  upcomingEvents: GeoHiveEventSummary[];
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

async function fetchJsonSafe<T>(
  path: string,
  runtimeEnv?: Record<string, unknown>,
  ttlMs = 30_000,
): Promise<T | null> {
  const base = getGeoHiveBaseUrl(runtimeEnv);
  const url = `${base}${path}`;
  const now = Date.now();
  const cached = memCache.get(url);
  if (cached && cached.expiresAt > now) {
    return cached.value as T;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as T;
    memCache.set(url, { value: data, expiresAt: now + ttlMs });
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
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
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 12);
  }
  return [];
}

function normalizeLinkItem(raw: Record<string, unknown>, index: number): GeoLinkItem | null {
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
  const slug = rawSlug && /^[a-z0-9][a-z0-9-]{1,100}$/.test(rawSlug) ? rawSlug : null;

  return {
    id: String(raw.id ?? `lnk_${index}`),
    profileHandle: String(raw.profileHandle ?? raw.profile_handle ?? "global").trim().toLowerCase() || "global",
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
    chapterCode: raw.chapterCode || raw.chapter_code
      ? String(raw.chapterCode ?? raw.chapter_code).trim().toLowerCase()
      : null,
    isPinned: Boolean(raw.isPinned ?? raw.is_pinned),
    publishedAt: String(raw.publishedAt ?? raw.published_at ?? raw.created_at ?? new Date().toISOString()),
    sortOrder: Number.isFinite(Number(raw.sortOrder ?? raw.sort_order))
      ? Number(raw.sortOrder ?? raw.sort_order)
      : index * 10,
    badge: typeof raw.badge === "string" && raw.badge.trim() ? raw.badge.trim() : undefined,
  };
}

function normalizeProfile(raw: Record<string, unknown>): GeoLinkProfile | null {
  const handle = String(raw.handle ?? "").trim().toLowerCase();
  const displayName = String(raw.displayName ?? raw.display_name ?? "").trim();
  if (!handle || !displayName) return null;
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

export async function fetchGeoLinksBundle(
  runtimeEnv?: Record<string, unknown>,
  options: { profileHandle?: string } = {},
): Promise<GeoLinksBundle> {
  const handle = (options.profileHandle || "global").trim().toLowerCase() || "global";
  const query = handle !== "global" ? `?profile=${encodeURIComponent(handle)}` : "";

  const [linksRes, chaptersRes, eventsRes, configRes] = await Promise.all([
    fetchJsonSafe<{
      profile?: Record<string, unknown>;
      profiles?: Array<Record<string, unknown>>;
      links?: Array<Record<string, unknown>>;
      bioLinks?: Array<Record<string, unknown>>;
      blogPosts?: Array<Record<string, unknown>>;
    }>(`/api/public/links${query}`, runtimeEnv),
    fetchJsonSafe<{
      chapters?: Array<{ code?: string; name?: string; flag?: string; members?: number }>;
    }>("/api/public/chapters", runtimeEnv),
    fetchJsonSafe<{
      events?: Array<{ slug?: string; title?: string; summary?: string; starts_at?: string; chapter_code?: string | null }>;
    }>("/api/public/events", runtimeEnv),
    fetchJsonSafe<{
      featureFlags?: { publicBannerText?: string };
      configs?: Record<string, unknown>;
    }>("/api/public/config", runtimeEnv),
  ]);

  const chapters: GeoHiveChapterSummary[] = Array.isArray(chaptersRes?.chapters)
    ? chaptersRes.chapters
        .filter((c) => typeof c.code === "string" && typeof c.name === "string")
        .map((c) => ({
          code: String(c.code).toLowerCase(),
          name: String(c.name),
          flag: String(c.flag || ""),
          members: Number(c.members || 0),
        }))
    : [];

  const membersCount = chapters.reduce((sum, c) => sum + c.members, 0);
  const upcomingEvents: GeoHiveEventSummary[] = Array.isArray(eventsRes?.events)
    ? eventsRes.events
        .filter((e) => typeof e.slug === "string" && typeof e.title === "string")
        .slice(0, 4)
        .map((e) => ({
          slug: String(e.slug),
          title: String(e.title),
          summary: String(e.summary || ""),
          startsAt: String(e.starts_at || ""),
          chapterCode: e.chapter_code ? String(e.chapter_code).toLowerCase() : null,
        }))
    : [];

  const bannerFromGeoLinks =
    configRes?.configs &&
    typeof configRes.configs["geolinks.settings"] === "object" &&
    configRes.configs["geolinks.settings"] !== null &&
    typeof (configRes.configs["geolinks.settings"] as Record<string, unknown>).bannerText === "string"
      ? String((configRes.configs["geolinks.settings"] as Record<string, unknown>).bannerText)
      : "";
  const bannerText = (
    bannerFromGeoLinks ||
    configRes?.featureFlags?.publicBannerText ||
    ""
  ).trim();

  let source: "geohive" | "fallback" = "fallback";
  let rawCombinedLinks: Array<Record<string, unknown>> = [];
  if (linksRes && (Array.isArray(linksRes.links) || Array.isArray(linksRes.bioLinks) || Array.isArray(linksRes.blogPosts))) {
    // GeoHive's /api/public/links contract: `links` is the full set and
    // bioLinks/blogPosts are overlapping subsets of it. Prefer `links` when
    // present; only combine the subsets for older response shapes.
    rawCombinedLinks = Array.isArray(linksRes.links)
      ? linksRes.links
      : [
          ...(Array.isArray(linksRes.bioLinks) ? linksRes.bioLinks : []),
          ...(Array.isArray(linksRes.blogPosts) ? linksRes.blogPosts : []),
        ];
    if (rawCombinedLinks.length > 0) {
      source = "geohive";
    }
  }

  const parsedRemoteLinks = rawCombinedLinks
    .map((item, idx) => normalizeLinkItem(item, idx))
    .filter((item): item is GeoLinkItem => item !== null);

  // Belt-and-braces: dedupe by id in case of overlapping arrays.
  const seenLinkIds = new Set<string>();
  const dedupedRemoteLinks = parsedRemoteLinks.filter((item) => {
    if (seenLinkIds.has(item.id)) return false;
    seenLinkIds.add(item.id);
    return true;
  });

  const allLinks = source === "geohive" ? dedupedRemoteLinks : [...FALLBACK_LINKS];

  // Auto-surface live upcoming GeoHive events into Bio Links when not already pinned manually.
  const baseUrl = getGeoHiveBaseUrl(runtimeEnv);
  if (upcomingEvents.length > 0) {
    const existingUrls = new Set(allLinks.map((l) => l.url));
    const evt = upcomingEvents[0];
    const evtUrl = `${baseUrl}/events/${encodeURIComponent(evt.slug)}`;
    if (!existingUrls.has(evtUrl)) {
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
  const profiles = remoteProfiles.length > 0 ? remoteProfiles : FALLBACK_PROFILES;

  let activeProfile =
    (profileFromLinksRes && profileFromLinksRes.handle === handle ? profileFromLinksRes : null) ||
    profiles.find((p) => p.handle === handle) ||
    null;

  if (!activeProfile) {
    const matchedChapter = chapters.find((c) => c.code === handle);
    if (matchedChapter) {
      activeProfile = {
        handle: matchedChapter.code,
        displayName: `I-GYM ${matchedChapter.name}`,
        eyebrow: `${matchedChapter.name} Chapter · Field Links`,
        bio: `Official chapter links, outreach dispatches, and resources from I-GYM ${matchedChapter.name}.`,
        locationLabel: `${matchedChapter.name} · ${matchedChapter.members} members`,
        chapterCode: matchedChapter.code,
        websiteUrl: `https://i-gymyouth.org/${matchedChapter.code}`,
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

  const effectiveLinks = scopedLinks.length > 0 ? scopedLinks : allLinks;

  const bioLinks = effectiveLinks
    .filter((l) => l.kind === "bio")
    .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || a.sortOrder - b.sortOrder);

  const blogPosts = allLinks
    .filter((l) => l.kind === "blog" && (handle === "global" || l.profileHandle === handle || l.chapterCode === handle))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || a.sortOrder - b.sortOrder);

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
    upcomingEvents,
  };
}

export async function resolveGeoShortlink(
  rawSlug: string,
  runtimeEnv?: Record<string, unknown>,
): Promise<{ slug: string; targetUrl: string; title: string; source: "geohive" | "fallback" } | null> {
  const slug = normalizeShortSlug(rawSlug);
  if (!slug) return null;

  const remote = await fetchJsonSafe<{
    slug?: string;
    targetUrl?: string;
    url?: string;
    title?: string;
  }>(`/api/public/links/resolve?slug=${encodeURIComponent(slug)}`, runtimeEnv, 15_000);

  if (remote) {
    const targetUrl = resolveSafeTargetUrl(remote.targetUrl ?? remote.url);
    if (targetUrl) {
      return {
        slug,
        targetUrl,
        title: String(remote.title || slug),
        source: "geohive",
      };
    }
  }

  const bundle = await fetchGeoLinksBundle(runtimeEnv);
  const match = bundle.allLinks.find((l) => l.shortSlug === slug) || FALLBACK_LINKS.find((l) => l.shortSlug === slug);
  if (!match) return null;
  const safeTarget = resolveSafeTargetUrl(match.url);
  if (!safeTarget) return null;

  return {
    slug,
    targetUrl: safeTarget,
    title: match.title,
    source: bundle.source,
  };
}
