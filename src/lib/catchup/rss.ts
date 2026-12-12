/**
 * Browser-safe RSS 2.0 / Atom reader for Catch Up.
 *
 * NOTE ON CORS: fetching cross-origin RSS from the browser is best-effort.
 * Many publishers do not send permissive `Access-Control-Allow-Origin`
 * headers, so `fetch` may be rejected. Every function here swallows errors
 * and returns an empty result instead of throwing, and the app always merges
 * these live posts with the curated seed-article dataset so the feed view is
 * never empty. This module deliberately avoids touching `window`, `document`,
 * or `DOMParser` at module scope, keeping it importable during server-side
 * prerendering and in Node-based unit tests.
 */

import type { FeedSource, RawFeedPost } from "@/types/catchup";

/** Maximum number of posts taken from a single feed. */
const MAX_POSTS_PER_FEED = 12;

/** Decode the small set of HTML entities that commonly appear in feeds. */
export function decodeEntities(input: string): string {
  if (!input) return "";
  return input.replace(
    /&(amp|lt|gt|quot|apos|nbsp|#0*39|#0*[xX]27);/gi,
    (_match: string, name: string): string => {
      switch (name.toLowerCase()) {
        case "amp":
          return "&";
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "quot":
          return '"';
        case "apos":
        case "#39":
        case "#039":
        case "#x27":
        case "#0x27":
          return "'";
        case "nbsp":
          return " ";
        default:
          return `&${name};`;
      }
    },
  );
}

/** Strip HTML markup, decode entities, and collapse whitespace to one line. */
export function stripHtml(input: string): string {
  if (!input) return "";
  const withoutBlocks = input.replace(
    /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    " ",
  );
  const withoutTags = withoutBlocks.replace(/<[^>]*>/g, " ");
  return decodeEntities(withoutTags).replace(/\s+/g, " ").trim();
}

/** Stable, compact FNV-1a hash used to derive an id from a permalink. */
function hashLink(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/** True when an element is an RSS/Atom `<link>` element. */
function isLinkElement(element: Element): boolean {
  const qualified = (element.tagName || "").toLowerCase();
  const local = (element.localName || element.nodeName || "").toLowerCase();
  return qualified === "link" || local === "link" || qualified.endsWith(":link");
}

/**
 * Find the first direct child element whose qualified or local name matches
 * one of the requested names. Handles namespaced tags such as `dc:date` and
 * `content:encoded` regardless of whether the feed declares a prefix.
 */
function firstChildElement(node: Element, names: string[]): Element | null {
  const children = Array.from(node.children || []);
  for (const name of names) {
    const target = name.toLowerCase();
    const match = children.find((child) => {
      const qualified = (child.tagName || "").toLowerCase();
      const local = (child.localName || child.nodeName || "").toLowerCase();
      return (
        qualified === target ||
        local === target ||
        qualified.split(":").pop() === target
      );
    });
    if (match) return match;
  }
  return null;
}

/** Read the trimmed text of the first matching child element. */
function firstText(node: Element, names: string[]): string {
  const element = firstChildElement(node, names);
  return element ? (element.textContent || "").trim() : "";
}

/**
 * Resolve a post permalink: Atom `rel="alternate"` hrefs take priority, then
 * RSS `<link>` text content, then any href present on a link element.
 */
function getLink(node: Element): string {
  const links = Array.from(node.children || []).filter(isLinkElement);

  const alternate = links.find((element) => {
    const rel = (element.getAttribute("rel") || "alternate").toLowerCase();
    return rel === "alternate" && Boolean(element.getAttribute("href"));
  });
  if (alternate) {
    return decodeEntities((alternate.getAttribute("href") || "").trim());
  }

  for (const element of links) {
    const text = (element.textContent || "").trim();
    if (text) return decodeEntities(text);
  }

  for (const element of links) {
    const href = (element.getAttribute("href") || "").trim();
    if (href) return decodeEntities(href);
  }

  return "";
}

/** Normalize a feed date to ISO-8601 when possible; keep raw text otherwise. */
function normalizeDate(raw: string): string {
  const text = decodeEntities(raw).trim();
  if (!text) return new Date(0).toISOString();
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  return text;
}

/**
 * Fetch and parse a single RSS/Atom feed. CORS, network, and parse failures
 * are swallowed: this function always resolves, never rejects.
 */
export async function fetchFeed(source: FeedSource): Promise<RawFeedPost[]> {
  try {
    if (typeof window === "undefined") return [];
    if (typeof fetch !== "function" || typeof DOMParser === "undefined") {
      return [];
    }

    const response = await fetch(source.url, { cache: "no-store" });
    if (!response.ok) return [];

    const xml = await response.text();
    if (!xml) return [];

    const parser = new DOMParser();
    let doc = parser.parseFromString(xml, "text/xml");

    // Malformed feeds should still be harvested when the browser can recover.
    if (doc.getElementsByTagName("parsererror").length > 0) {
      doc = parser.parseFromString(xml, "text/html");
    }

    const rssItems = Array.from(doc.getElementsByTagName("item"));
    const entries =
      rssItems.length > 0
        ? rssItems
        : Array.from(doc.getElementsByTagName("entry"));

    const posts: RawFeedPost[] = [];
    for (const entry of entries) {
      const title = stripHtml(firstText(entry, ["title"]));
      const link = getLink(entry);
      if (!title && !link) continue;

      const publishedAt = normalizeDate(
        firstText(entry, ["pubDate", "published", "updated", "dc:date", "date"]),
      );
      const summary = stripHtml(
        firstText(entry, ["description", "summary", "content:encoded", "content"]),
      ).slice(0, 500);
      const content = stripHtml(
        firstText(entry, ["content:encoded", "content", "description"]),
      ).slice(0, 4000);

      posts.push({
        id: `feed-${hashLink(link || title)}`,
        title: title || "Untitled",
        link,
        source: source.name,
        publishedAt,
        summary,
        content: content || undefined,
      });

      if (posts.length >= MAX_POSTS_PER_FEED) break;
    }

    return posts;
  } catch {
    // CORS failures and malformed documents must never break the caller.
    return [];
  }
}

/**
 * Fetch many feeds with bounded concurrency. Results are flattened, deduped
 * by stable id, and sorted newest first. Never throws.
 */
export async function fetchAllFeeds(
  sources: FeedSource[],
  concurrency = 4,
): Promise<RawFeedPost[]> {
  try {
    const limit =
      Number.isFinite(concurrency) && concurrency > 0
        ? Math.max(1, Math.floor(concurrency))
        : 4;

    const collected: RawFeedPost[] = [];
    for (let i = 0; i < sources.length; i += limit) {
      const batch = sources.slice(i, i + limit);
      const batches = await Promise.all(batch.map((source) => fetchFeed(source)));
      for (const posts of batches) {
        collected.push(...posts);
      }
    }

    const seen = new Set<string>();
    const unique = collected.filter((post) => {
      if (!post.id || seen.has(post.id)) return false;
      seen.add(post.id);
      return true;
    });

    unique.sort((a, b) => {
      const timeA = Date.parse(a.publishedAt) || 0;
      const timeB = Date.parse(b.publishedAt) || 0;
      return timeB - timeA;
    });

    return unique;
  } catch {
    return [];
  }
}
