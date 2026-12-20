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

// ---------------------------------------------------------------------------
// Safe Markdown: escape-first renderer (no raw HTML passthrough) covering
// ATX/setext headings (demoted one level so page titles keep <h1>), fenced
// code, blockquotes, hr, GFM tables, nested ordered/unordered/task lists,
// and inline code/emphasis/strikethrough/links/images/autolinks. Link and
// image targets must pass safeMarkdownUrl (http/https or root-relative);
// anything else stays as literal text. Headings keep the historical demotion
// (## -> <h3>, ### -> <h4>) so existing bios render unchanged.
// ---------------------------------------------------------------------------

const MD_HARD_BREAK = "\u0001";

function safeMarkdownUrl(raw: string): string {
  return resolveSafeTargetUrl(raw);
}

function markdownHeadingTag(level: number): string {
  return ["h2", "h3", "h4", "h5", "h6", "h6"][Math.min(Math.max(level, 1), 6) - 1];
}

function parseMarkdownLinkDest(inner: string): { url: string; title: string } | null {
  const text = inner.trim();
  if (!text) return null;
  const readTitle = (rest: string): string | null => {
    const r = rest.trim();
    if (!r) return "";
    const m =
      r.match(/^"([^"]*)"$/) || r.match(/^'([^']*)'$/) || r.match(/^\(([^)]*)\)$/);
    return m ? m[1] : null;
  };
  if (text.startsWith("<")) {
    const end = text.indexOf(">");
    if (end < 0) return null;
    const title = readTitle(text.slice(end + 1));
    if (title === null) return null;
    return { url: text.slice(1, end), title };
  }
  const m = text.match(/^(\S+)(?:\s+([\s\S]+))?$/);
  if (!m) return null;
  const title = m[2] !== undefined ? readTitle(m[2]) : "";
  if (title === null) return null;
  return { url: m[1], title };
}

function findMarkdownLabelEnd(text: string, openBracket: number): number {
  let depth = 0;
  for (let i = openBracket; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "[") depth++;
    else if (c === "]") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function renderMarkdownInline(text: string, allowLinks = true, allowImages = true): string {
  let out = "";
  let lit = "";
  const flush = () => {
    if (lit) {
      out += escapeHtml(lit);
      lit = "";
    }
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === MD_HARD_BREAK) {
      flush();
      out += "<br>";
      i++;
      continue;
    }
    if (ch === "\\" && i + 1 < text.length && "\\`*_{}[]()#+-.!>|~<".includes(text[i + 1])) {
      lit += text[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      let run = 1;
      while (text[i + run] === "`") run++;
      const marker = "`".repeat(run);
      let close = -1;
      let search = i + run;
      while ((search = text.indexOf(marker, search)) >= 0) {
        if (text[search + run] !== "`" && text[search - 1] !== "`") {
          close = search;
          break;
        }
        search += run;
      }
      if (close >= 0) {
        let content = text.slice(i + run, close).replace(/\n/g, " ");
        if (
          content.length > 1 &&
          content.startsWith(" ") &&
          content.endsWith(" ") &&
          content.trim()
        ) {
          content = content.slice(1, -1);
        }
        flush();
        out += `<code>${escapeHtml(content)}</code>`;
        i = close + run;
        continue;
      }
      lit += marker;
      i += run;
      continue;
    }
    // Images and links: ![alt](dest) / [text](dest)
    const isImage = allowImages && ch === "!" && text[i + 1] === "[";
    const isLink = allowLinks && ch === "[";
    if (isImage || isLink) {
      const open = isImage ? i + 1 : i;
      const labelEnd = findMarkdownLabelEnd(text, open);
      if (labelEnd > open && text[labelEnd + 1] === "(") {
        let depth = 0;
        let destEnd = -1;
        for (let j = labelEnd + 1; j < text.length; j++) {
          const c = text[j];
          if (c === "\\") {
            j++;
            continue;
          }
          if (c === "(") depth++;
          else if (c === ")") {
            depth--;
            if (depth === 0) {
              destEnd = j;
              break;
            }
          }
        }
        if (destEnd > labelEnd + 1) {
          const label = text.slice(open + 1, labelEnd);
          const dest = parseMarkdownLinkDest(text.slice(labelEnd + 2, destEnd));
          const href = dest ? safeMarkdownUrl(dest.url) : "";
          if (dest && href) {
            flush();
            const titleAttr = dest.title ? ` title="${escapeHtml(dest.title)}"` : "";
            if (isImage) {
              const alt = label.replace(/[*_`~]/g, "").trim().slice(0, 500);
              out += `<img src="${escapeHtml(href)}" alt="${escapeHtml(alt)}"${titleAttr} loading="lazy">`;
            } else {
              out += `<a href="${escapeHtml(href)}"${titleAttr} target="_blank" rel="noopener noreferrer">${renderMarkdownInline(label, false, true)}</a>`;
            }
            i = destEnd + 1;
            continue;
          }
          lit += text.slice(i, destEnd + 1);
          i = destEnd + 1;
          continue;
        }
      }
      lit += ch;
      i++;
      continue;
    }
    // Autolink <https://...>
    if (allowLinks && ch === "<") {
      const end = text.indexOf(">", i + 1);
      if (end > i + 1) {
        const inner = text.slice(i + 1, end).trim();
        const href = safeMarkdownUrl(inner);
        if (href && /^[a-z][a-z0-9+.-]*:\/\//i.test(inner)) {
          flush();
          out += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(inner)}</a>`;
          i = end + 1;
          continue;
        }
        lit += text.slice(i, end + 1);
        i = end + 1;
        continue;
      }
    }
    // Bare URL autolink (GFM): http(s):// or www. at a word boundary.
    const isWww = text.startsWith("www.", i);
    if (
      allowLinks &&
      (text.startsWith("http://", i) || text.startsWith("https://", i) || isWww) &&
      (i === 0 || /[\s(\[]/.test(text[i - 1]))
    ) {
      let j = i;
      while (j < text.length && !/[\s<]/.test(text[j])) j++;
      let url = text.slice(i, j);
      let trail = "";
      while (url && /[.,;:!?]$/.test(url)) {
        trail = url.slice(-1) + trail;
        url = url.slice(0, -1);
      }
      while (
        url.endsWith(")") &&
        url.split("(").length - 1 < url.split(")").length - 1
      ) {
        trail = ")" + trail;
        url = url.slice(0, -1);
      }
      const href = safeMarkdownUrl(isWww ? `https://${url}` : url);
      if (href) {
        flush();
        out += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>${escapeHtml(trail)}`;
        i = j;
        continue;
      }
    }
    // Strikethrough ~~text~~
    if (ch === "~" && text[i + 1] === "~") {
      const close = text.indexOf("~~", i + 2);
      if (close > i + 2) {
        const content = text.slice(i + 2, close);
        if (content.trim() && content === content.trim() && !content.includes("\n")) {
          flush();
          out += `<del>${renderMarkdownInline(content, allowLinks, allowImages)}</del>`;
          i = close + 2;
          continue;
        }
      }
      lit += "~~";
      i += 2;
      continue;
    }
    // Emphasis: ***both*** / **bold** / *italic* (and _ variants).
    if (ch === "*" || ch === "_") {
      let run = 1;
      while (text[i + run] === ch) run++;
      let handled = false;
      for (const use of [3, 2, 1].filter((n) => n <= run)) {
        const after = text[i + use];
        if (!after || /\s/.test(after)) continue;
        if (ch === "_" && i > 0 && /[\w]/.test(text[i - 1])) continue;
        const marker = ch.repeat(use);
        let close = -1;
        let search = i + use;
        while ((search = text.indexOf(marker, search)) >= 0) {
          const before = text[search - 1];
          if (!before || /\s/.test(before)) {
            search += use;
            continue;
          }
          if (ch === "_" && /[\w]/.test(text[search + use] || "")) {
            search += use;
            continue;
          }
          close = search;
          break;
        }
        if (close < 0) continue;
        const content = text.slice(i + use, close);
        if (!content.trim()) continue;
        flush();
        const inner = renderMarkdownInline(content, allowLinks, allowImages);
        out +=
          use === 3
            ? `<strong><em>${inner}</em></strong>`
            : use === 2
              ? `<strong>${inner}</strong>`
              : `<em>${inner}</em>`;
        i = close + use;
        // Leftover marker chars from a longer run stay literal next pass.
        handled = true;
        break;
      }
      if (handled) continue;
      lit += ch.repeat(run);
      i += run;
      continue;
    }
    lit += ch;
    i++;
  }
  flush();
  return out;
}

interface MarkdownListMarker {
  indent: number;
  ordered: boolean;
  markerKey: string;
  number: number;
  content: string;
  contentIndent: number;
}

function matchMarkdownListMarker(line: string): MarkdownListMarker | null {
  const ul = line.match(/^(\s*)([-*+])(\s+)(.*)$/);
  if (ul) {
    return {
      indent: ul[1].length,
      ordered: false,
      markerKey: ul[2],
      number: 0,
      content: ul[4],
      contentIndent: ul[1].length + ul[2].length + ul[3].length,
    };
  }
  const ol = line.match(/^(\s*)(\d{1,9})([.)])(\s+)(.*)$/);
  if (ol) {
    return {
      indent: ol[1].length,
      ordered: true,
      markerKey: ol[3],
      number: parseInt(ol[2], 10),
      content: ol[5],
      contentIndent: ol[1].length + ol[2].length + 1 + ol[4].length,
    };
  }
  return null;
}

function splitMarkdownTableRow(line: string): string[] {
  let t = line.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "\\" && t[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (t[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += t[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

function markdownTableAligns(lines: string[], i: number): string[] | null {
  if (!lines[i] || !lines[i].includes("|") || i + 1 >= lines.length) return null;
  const header = splitMarkdownTableRow(lines[i]);
  const delim = splitMarkdownTableRow(lines[i + 1]);
  if (header.length !== delim.length || delim.length === 0) return null;
  const aligns: string[] = [];
  for (const cell of delim) {
    if (!/^:?-{1,}:?$/.test(cell)) return null;
    aligns.push(
      cell.startsWith(":") && cell.endsWith(":")
        ? "center"
        : cell.endsWith(":")
          ? "right"
          : cell.startsWith(":")
            ? "left"
            : "",
    );
  }
  return aligns;
}

function isMarkdownBlockStart(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (/^(```+|~~~+)/.test(t)) return true;
  if (/^#{1,6}(\s|$)/.test(t)) return true;
  if (t.startsWith(">")) return true;
  if (/^([-*_])(\s*\1){2,}$/.test(t)) return true;
  if (matchMarkdownListMarker(line)) return true;
  return false;
}

function renderMarkdownBlocks(md: string): string[] {
  const lines = md
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/^\t+/, (m) => " ".repeat(m.length * 4)));
  const blocks: string[] = [];
  let i = 0;

  const renderList = (start: number): number => {
    const first = matchMarkdownListMarker(lines[start]);
    if (!first) return start + 1;
    const baseIndent = first.indent;
    const sameList = (m: MarkdownListMarker) =>
      m.ordered === first.ordered && m.markerKey === first.markerKey;
    const items: string[][] = [];
    let ended = false;
    while (i < lines.length && !ended) {
      const m = matchMarkdownListMarker(lines[i]);
      if (!m || m.indent !== baseIndent || !sameList(m)) break;
      const contentLines: string[] = [m.content];
      i++;
      while (i < lines.length) {
        const raw = lines[i];
        if (!raw.trim()) {
          let j = i + 1;
          while (j < lines.length && !lines[j].trim()) j++;
          if (j >= lines.length) {
            i = j;
            ended = true;
            break;
          }
          const nm = matchMarkdownListMarker(lines[j]);
          if (nm && nm.indent === baseIndent && sameList(nm)) {
            i = j;
            break;
          }
          if ((lines[j].match(/^\s*/)?.[0].length ?? 0) >= m.contentIndent) {
            contentLines.push("");
            i++;
            continue;
          }
          i = j;
          ended = true;
          break;
        }
        const nm = matchMarkdownListMarker(raw);
        if (nm && nm.indent === baseIndent && sameList(nm)) break;
        const indent = raw.match(/^\s*/)?.[0].length ?? 0;
        if (indent >= m.contentIndent) {
          contentLines.push(raw.slice(m.contentIndent));
          i++;
          continue;
        }
        if (isMarkdownBlockStart(raw)) {
          ended = true;
          break;
        }
        contentLines.push(raw.trim());
        i++;
      }
      items.push(contentLines);
    }
    const tag = first.ordered ? "ol" : "ul";
    const startAttr =
      first.ordered && first.number !== 1 ? ` start="${first.number}"` : "";
    const rendered = items.map((contentLines) => {
      const rawTask = contentLines[0].match(/^\[(x|X| )\] ([\s\S]*)$/);
      if (rawTask) {
        const checked = rawTask[1].toLowerCase() === "x" ? " checked" : "";
        const restLines = [rawTask[2], ...contentLines.slice(1)];
        let rest = renderMarkdownBlocks(restLines.join("\n")).join("\n");
        const restP = rest.match(/^<p>([\s\S]*)<\/p>$/);
        if (restP) rest = restP[1];
        return `<li><input type="checkbox" disabled${checked}> ${rest}</li>`;
      }
      let html = renderMarkdownBlocks(contentLines.join("\n")).join("\n");
      const singleP = html.match(/^<p>([\s\S]*)<\/p>$/);
      if (singleP) html = singleP[1];
      return `<li>${html}</li>`;
    });
    blocks.push(`<${tag}${startAttr}>\n${rendered.join("\n")}\n</${tag}>`);
    return i;
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i++;
      continue;
    }
    // Fenced code block.
    const fence = line.match(/^\s{0,3}(```+|~~~+)([^`~]*)$/);
    if (fence && (fence[1][0] !== "`" || !fence[2]?.includes("`"))) {
      const markerChar = fence[1][0];
      const fenceLen = fence[1].length;
      const info = (fence[2] || "").trim().split(/\s+/)[0] || "";
      const lang = /^[a-zA-Z0-9_-]+$/.test(info) ? info : "";
      const codeLines: string[] = [];
      i++;
      while (i < lines.length) {
        const close = lines[i].match(/^\s{0,3}(```+|~~~+)\s*$/);
        if (close && close[1][0] === markerChar && close[1].length >= fenceLen) {
          i++;
          break;
        }
        codeLines.push(lines[i]);
        i++;
      }
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      const body = codeLines.length ? `${escapeHtml(codeLines.join("\n"))}\n` : "";
      blocks.push(`<pre><code${cls}>${body}</code></pre>`);
      continue;
    }
    // ATX heading (## -> <h3> etc: demoted, see header note).
    const heading = line.match(/^\s{0,3}(#{1,6})(?:\s+(.*?))?\s*$/);
    if (heading && (heading[2] !== undefined || /^#{1,6}\s*$/.test(trimmed))) {
      const tag = markdownHeadingTag(heading[1].length);
      const content = (heading[2] || "").replace(/\s+#+\s*$/, "");
      blocks.push(`<${tag}>${renderMarkdownInline(content)}</${tag}>`);
      i++;
      continue;
    }
    // Setext heading.
    if (i + 1 < lines.length && /^[ \t]*(=+|-+)[ \t]*$/.test(lines[i + 1])) {
      const level = lines[i + 1].trim().startsWith("=") ? 1 : 2;
      const tag = markdownHeadingTag(level);
      blocks.push(`<${tag}>${renderMarkdownInline(trimmed)}</${tag}>`);
      i += 2;
      continue;
    }
    // Thematic break.
    if (/^([-*_])(\s*\1){2,}$/.test(trimmed)) {
      blocks.push("<hr>");
      i++;
      continue;
    }
    // Blockquote.
    if (/^\s{0,3}>/.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) {
        inner.push(lines[i].replace(/^\s{0,3}>\s?/, ""));
        i++;
      }
      const innerHtml = renderMarkdownBlocks(inner.join("\n")).join("\n");
      blocks.push(`<blockquote>\n${innerHtml}\n</blockquote>`);
      continue;
    }
    // GFM table.
    const aligns = markdownTableAligns(lines, i);
    if (aligns) {
      const header = splitMarkdownTableRow(line);
      const cell = (text: string, align: string, head: boolean) => {
        const tag = head ? "th" : "td";
        const style = align ? ` style="text-align:${align}"` : "";
        return `<${tag}${style}>${renderMarkdownInline(text)}</${tag}>`;
      };
      let html = `<table>\n<thead>\n<tr>${header.map((c, cIdx) => cell(c, aligns[cIdx], true)).join("")}</tr>\n</thead>`;
      i += 2;
      const rows: string[] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        const cells = splitMarkdownTableRow(lines[i]);
        while (cells.length < header.length) cells.push("");
        rows.push(
          `<tr>${cells.slice(0, header.length).map((c, cIdx) => cell(c, aligns[cIdx], false)).join("")}</tr>`,
        );
        i++;
      }
      if (rows.length) html += `\n<tbody>\n${rows.join("\n")}\n</tbody>`;
      html += "\n</table>";
      blocks.push(html);
      continue;
    }
    // Lists.
    if (matchMarkdownListMarker(line)) {
      i = renderList(i);
      continue;
    }
    // Paragraph: consecutive lines until a blank line or another block.
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      if (!cur.trim()) break;
      if (paraLines.length > 0) {
        if (/^[ \t]*(=+|-+)[ \t]*$/.test(cur)) break;
        if (isMarkdownBlockStart(cur)) break;
        if (markdownTableAligns(lines, i)) break;
      }
      paraLines.push(cur);
      i++;
    }
    const text = paraLines
      .map((l, idx) => {
        const hard =
          idx < paraLines.length - 1 && (/ {2,}$/.test(l) || /[^\\]\\$/.test(l));
        const body = l.trim().replace(/\\$/, "");
        return idx < paraLines.length - 1 ? body + (hard ? MD_HARD_BREAK : " ") : body;
      })
      .join("");
    blocks.push(`<p>${renderMarkdownInline(text)}</p>`);
  }
  return blocks;
}

export function renderSafeMarkdown(md: string): string {
  return renderMarkdownBlocks(md || "").join("\n");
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
