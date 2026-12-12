/**
 * Local-first persistence for the Catch Up app.
 *
 * IndexedDB (via Dexie) is the primary store. Every operation degrades to
 * localStorage when IndexedDB is unavailable (private browsing, restricted
 * WebViews). Nothing in this module touches browser globals at import time.
 */
import type {
  AppSettings,
  Article,
  CardRecord,
  QuizAttempt,
  RawFeedPost,
  SrsRecord,
} from "@/types/catchup";

export interface CatchUpSnapshot {
  articles: Article[];
  cards: CardRecord[];
  attempts: QuizAttempt[];
  srs: SrsRecord[];
  settings: AppSettings | null;
  feedPosts: RawFeedPost[];
}

type DexieDb = {
  articles: {
    bulkPut(items: Article[]): Promise<unknown>;
    toArray(): Promise<Article[]>;
  };
  cards: {
    put(item: CardRecord): Promise<unknown>;
    toArray(): Promise<CardRecord[]>;
  };
  attempts: {
    put(item: QuizAttempt): Promise<unknown>;
    toArray(): Promise<QuizAttempt[]>;
  };
  srs: {
    put(item: SrsRecord): Promise<unknown>;
    toArray(): Promise<SrsRecord[]>;
  };
  kv: {
    put(item: { key: string; value: string }): Promise<unknown>;
    get(key: string): Promise<{ key: string; value: string } | undefined>;
  };
  feedPosts: {
    bulkPut(items: RawFeedPost[]): Promise<unknown>;
    clear(): Promise<unknown>;
    toArray(): Promise<RawFeedPost[]>;
  };
};

let dbPromise: Promise<DexieDb | null> | null = null;

async function openDb(): Promise<DexieDb | null> {
  if (typeof window === "undefined") return null;
  if (dbPromise) return dbPromise;
  dbPromise = (async () => {
    try {
      const { default: Dexie } = await import("dexie");
      const db = new Dexie("catchup-db");
      db.version(1).stores({
        articles: "id, sourceId, domain, publishedAt",
        cards: "articleId, status",
        attempts: "id, questionId, articleId, at",
        srs: "concept, articleId, dueAt",
        kv: "key",
        feedPosts: "id, source, publishedAt",
      });
      return db as unknown as DexieDb;
    } catch {
      return null;
    }
  })();
  return dbPromise;
}

const LS_PREFIX = "catchup:v1:";

function lsGet<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(LS_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function lsSet(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
  } catch {
    /* Quota or disabled storage — the in-memory store still works. */
  }
}

export async function loadAll(): Promise<CatchUpSnapshot> {
  const db = await openDb();
  const fallback: CatchUpSnapshot = {
    articles: lsGet<Article[]>("articles", []),
    cards: lsGet<CardRecord[]>("cards", []),
    attempts: lsGet<QuizAttempt[]>("attempts", []),
    srs: lsGet<SrsRecord[]>("srs", []),
    settings: lsGet<AppSettings | null>("settings", null),
    feedPosts: lsGet<RawFeedPost[]>("feedPosts", []),
  };
  if (!db) return fallback;
  try {
    const [articles, cards, attempts, srs, settingsRow, feedPosts] =
      await Promise.all([
        db.articles.toArray(),
        db.cards.toArray(),
        db.attempts.toArray(),
        db.srs.toArray(),
        db.kv.get("settings"),
        db.feedPosts.toArray(),
      ]);
    return {
      articles: articles.length ? articles : fallback.articles,
      cards: cards.length ? cards : fallback.cards,
      attempts: attempts.length ? attempts : fallback.attempts,
      srs: srs.length ? srs : fallback.srs,
      settings: settingsRow
        ? (JSON.parse(settingsRow.value) as AppSettings)
        : fallback.settings,
      feedPosts: feedPosts.length ? feedPosts : fallback.feedPosts,
    };
  } catch {
    return fallback;
  }
}

export async function saveArticles(articles: Article[]): Promise<void> {
  lsSet("articles", articles);
  const db = await openDb();
  if (!db) return;
  try {
    await db.articles.bulkPut(articles);
  } catch {
    /* localStorage copy already persisted. */
  }
}

export async function saveCard(card: CardRecord): Promise<void> {
  const all = lsGet<CardRecord[]>("cards", []);
  lsSet("cards", [...all.filter((c) => c.articleId !== card.articleId), card]);
  const db = await openDb();
  if (!db) return;
  try {
    await db.cards.put(card);
  } catch {
    /* no-op */
  }
}

export async function removeCard(articleId: string): Promise<void> {
  lsSet(
    "cards",
    lsGet<CardRecord[]>("cards", []).filter((c) => c.articleId !== articleId),
  );
  const db = await openDb();
  if (!db) return;
  try {
    // Dexie Table.delete is available on the real object; keep this defensive.
    await (db.cards as unknown as { delete: (k: string) => Promise<void> }).delete(
      articleId,
    );
  } catch {
    /* no-op */
  }
}

export async function saveAttempt(attempt: QuizAttempt): Promise<void> {
  const all = lsGet<QuizAttempt[]>("attempts", []);
  lsSet("attempts", [...all.filter((a) => a.id !== attempt.id), attempt]);
  const db = await openDb();
  if (!db) return;
  try {
    await db.attempts.put(attempt);
  } catch {
    /* no-op */
  }
}

export async function saveSrs(records: SrsRecord | SrsRecord[]): Promise<void> {
  const incoming = Array.isArray(records) ? records : [records];
  const all = lsGet<SrsRecord[]>("srs", []);
  const byConcept = new Map(all.map((r) => [r.concept, r]));
  incoming.forEach((r) => byConcept.set(r.concept, r));
  lsSet("srs", [...byConcept.values()]);
  const db = await openDb();
  if (!db) return;
  try {
    for (const r of incoming) await db.srs.put(r);
  } catch {
    /* no-op */
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  lsSet("settings", settings);
  const db = await openDb();
  if (!db) return;
  try {
    await db.kv.put({ key: "settings", value: JSON.stringify(settings) });
  } catch {
    /* no-op */
  }
}

export async function saveFeedPosts(posts: RawFeedPost[]): Promise<void> {
  lsSet("feedPosts", posts);
  const db = await openDb();
  if (!db) return;
  try {
    await db.feedPosts.clear();
    await db.feedPosts.bulkPut(posts);
  } catch {
    /* no-op */
  }
}

export async function clearAll(): Promise<void> {
  if (typeof window === "undefined") return;
  Object.keys(window.localStorage)
    .filter((k) => k.startsWith(LS_PREFIX))
    .forEach((k) => window.localStorage.removeItem(k));
  const db = await openDb();
  if (!db) return;
  try {
    await Promise.all([
      db.articles.bulkPut([]),
      db.feedPosts.clear(),
    ]);
  } catch {
    /* no-op */
  }
}
