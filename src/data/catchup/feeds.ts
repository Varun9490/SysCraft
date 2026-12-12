/**
 * Built-in RSS/Atom feed sources for the Catch Up article pipeline.
 *
 * This module is intentionally data-only: it imports just the shared type
 * contract, touches no browser globals, and is safe to import from server
 * components, Node-based unit tests, and restricted iframes.
 *
 * The live feed client in `src/lib/catchup/rss.ts` is best-effort (browser CORS
 * frequently blocks cross-origin RSS), so the app always merges these sources
 * with a curated seed-article dataset. These entries define the *default*
 * source list shown in settings; users can enable, disable, or add their own.
 */

import type { FeedSource } from "@/types/catchup";

/**
 * The eleven curated engineering blogs that ship with Catch Up.
 * Ids are stable and must never change — they are persisted in app settings
 * and used to reconcile user overrides across upgrades.
 */
export const BUILTIN_FEEDS: FeedSource[] = [
  {
    id: "netflix",
    name: "Netflix Technology Blog",
    url: "https://netflixtechblog.com/feed",
    enabled: true,
    builtin: true,
  },
  {
    id: "uber",
    name: "Uber Engineering",
    url: "https://www.uber.com/blog/engineering/rss/",
    enabled: true,
    builtin: true,
  },
  {
    id: "cloudflare",
    name: "Cloudflare Blog",
    url: "https://blog.cloudflare.com/rss/",
    enabled: true,
    builtin: true,
  },
  {
    id: "discord",
    name: "Discord Blog",
    url: "https://discord.com/blog/rss.xml",
    enabled: true,
    builtin: true,
  },
  {
    id: "meta",
    name: "Meta Engineering",
    url: "https://engineering.fb.com/feed/",
    enabled: true,
    builtin: true,
  },
  {
    id: "stripe",
    name: "Stripe Blog",
    url: "https://stripe.com/blog/feed.rss",
    enabled: true,
    builtin: true,
  },
  {
    id: "aws",
    name: "AWS Architecture Blog",
    url: "https://aws.amazon.com/blogs/architecture/feed/",
    enabled: true,
    builtin: true,
  },
  {
    id: "doordash",
    name: "DoorDash Engineering",
    url: "https://careers.doordash.com/blog/engineering/feed/",
    enabled: true,
    builtin: true,
  },
  {
    id: "grab",
    name: "Grab Engineering",
    url: "https://engineering.grab.com/feed.xml",
    enabled: true,
    builtin: true,
  },
  {
    id: "highscalability",
    name: "High Scalability",
    url: "http://highscalability.com/feed",
    enabled: true,
    builtin: true,
  },
  {
    id: "bytebytego",
    name: "ByteByteGo Blog",
    url: "https://blog.bytebytego.com/feed",
    enabled: true,
    builtin: true,
  },
];

/**
 * Return a fresh, fully independent copy of the built-in sources so callers
 * can freely mutate the result (toggle `enabled`, edit URLs, etc.) without
 * ever affecting the shared `BUILTIN_FEEDS` constant.
 */
export function defaultFeedSources(): FeedSource[] {
  return BUILTIN_FEEDS.map((source) => ({ ...source }));
}
