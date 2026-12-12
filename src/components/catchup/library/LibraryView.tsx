"use client";

import { motion } from "framer-motion";
import { Bookmark, Check, RefreshCw, Search, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { haptic } from "@/lib/catchup/native";
import { buildArticleFromPost } from "@/lib/catchup/ai/ingest";
import { cn, domainStyle, DOMAIN_SHORT, formatDate, Spinner } from "@/components/catchup/ui/primitives";
import { useCatchUpStore } from "@/store/catchup/useCatchUpStore";
import type { Article, CardStatus } from "@/types/catchup";

type Filter = "all" | "saved" | "learned";
type GroupBy = "domain" | "source";

function LibraryRow({
  article,
  status,
  onOpen,
}: {
  article: Article;
  status: CardStatus | undefined;
  onOpen: () => void;
}) {
  return (
    <motion.button
      type="button"
      layout
      onClick={() => {
        void haptic("selection");
        onOpen();
      }}
      className="flex w-full items-start gap-3 rounded-xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface))] px-3.5 py-3 text-left active:scale-[0.99]"
    >
      <span
        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-[10px] font-bold"
        style={domainStyle(article.domain)}
      >
        {status === "learned" ? <Check size={13} /> : <Bookmark size={12} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold leading-snug line-clamp-2">{article.title}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[rgb(var(--cu-text-3))]">
          <span>{article.sourceName}</span>
          <span>·</span>
          <span>{formatDate(article.publishedAt)}</span>
          <span>·</span>
          <span className="cu-mono" style={{ color: `hsl(${article.domain.length * 11} 60% 68%)` }}>
            {DOMAIN_SHORT[article.domain]}
          </span>
        </div>
      </div>
    </motion.button>
  );
}

export function LibraryView({ onOpen }: { onOpen: (id: string) => void }) {
  const articles = useCatchUpStore((s) => s.articles);
  const cards = useCatchUpStore((s) => s.cards);
  const feedPosts = useCatchUpStore((s) => s.feedPosts);
  const syncFeeds = useCatchUpStore((s) => s.syncFeeds);
  const setActiveTab = useCatchUpStore((s) => s.setActiveTab);
  const startQuiz = useCatchUpStore((s) => s.startQuiz);
  const aiSettings = useCatchUpStore((s) => s.settings.ai);
  const ingestArticle = useCatchUpStore((s) => s.ingestArticle);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [groupBy, setGroupBy] = useState<GroupBy>("domain");
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState("");
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [aiError, setAiError] = useState("");

  const saved = useMemo(
    () => articles.filter((a) => cards[a.id]?.status === "saved"),
    [articles, cards],
  );
  const learned = useMemo(
    () => articles.filter((a) => cards[a.id]?.status === "learned"),
    [articles, cards],
  );

  const results = useMemo(() => {
    const base = filter === "saved" ? saved : filter === "learned" ? learned : [...saved, ...learned];
    const q = query.trim().toLowerCase();
    return q
      ? base.filter((a) =>
          `${a.title} ${a.sourceName} ${a.domain} ${a.tags.join(" ")}`
            .toLowerCase()
            .includes(q),
        )
      : base;
  }, [filter, saved, learned, query]);

  const groups = useMemo(() => {
    const map = new Map<string, Article[]>();
    results.forEach((a) => {
      const key = groupBy === "domain" ? a.domain : a.sourceName;
      map.set(key, [...(map.get(key) ?? []), a]);
    });
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [results, groupBy]);

  async function sync() {
    setSyncing(true);
    setSyncNote("");
    const count = await syncFeeds();
    setSyncNote(count ? `${count} recent posts from enabled feeds` : "No new posts (feeds may block cross-origin requests)");
    setSyncing(false);
  }

  return (
    <div className="cu-no-scrollbar h-full overflow-y-auto px-4 pb-8 pt-5">
      <div className="flex items-baseline justify-between">
        <h1 className="text-[24px] font-semibold tracking-[-0.025em]">Library</h1>
        <span className="cu-mono text-[10px] text-[rgb(var(--cu-text-3))]">
          {saved.length} saved · {learned.length} learned
        </span>
      </div>

      <div className="mt-4 flex items-center gap-2 rounded-xl border border-[rgb(var(--cu-line)/0.1)] bg-[rgb(var(--cu-surface))] px-3">
        <Search size={15} className="shrink-0 text-[rgb(var(--cu-text-3))]" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search titles, sources, concepts"
          className="w-full bg-transparent py-3 text-[12px] outline-none placeholder:text-[rgb(var(--cu-text-3))]"
        />
      </div>

      <div className="mt-3 flex items-center gap-1.5">
        {(["all", "saved", "learned"] as Filter[]).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-[10px] font-semibold capitalize transition-colors",
              filter === f
                ? "border-[rgb(var(--cu-accent)/0.4)] bg-[rgb(var(--cu-accent)/0.12)] text-[rgb(var(--cu-accent))]"
                : "border-[rgb(var(--cu-line)/0.08)] text-[rgb(var(--cu-text-3))]",
            )}
          >
            {f}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setGroupBy((g) => (g === "domain" ? "source" : "domain"))}
          className="ml-auto rounded-full border border-[rgb(var(--cu-line)/0.08)] px-3 py-1.5 text-[10px] font-medium text-[rgb(var(--cu-text-2))]"
        >
          by {groupBy}
        </button>
      </div>

      {learned.length > 0 && (
        <button
          type="button"
          onClick={() => startQuiz(8)}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-[rgb(var(--cu-accent)/0.25)] bg-[rgb(var(--cu-accent)/0.08)] py-3 text-[12px] font-semibold text-[rgb(var(--cu-accent))]"
        >
          <Sparkles size={14} /> Quiz your learned cards
        </button>
      )}

      <div className="mt-5 space-y-5">
        {groups.length === 0 && (
          <p className="rounded-xl border border-dashed border-[rgb(var(--cu-line)/0.12)] p-6 text-center text-[12px] text-[rgb(var(--cu-text-3))]">
            Nothing here yet. Swipe right or tap a card&apos;s bookmark to add it.
          </p>
        )}
        {groups.map(([key, items]) => (
          <div key={key}>
            <p className="cu-mono mb-2 text-[9px] font-bold uppercase tracking-[0.16em] text-[rgb(var(--cu-text-3))]">
              {key} · {items.length}
            </p>
            <div className="space-y-2">
              {items.map((a) => (
                <LibraryRow
                  key={a.id}
                  article={a}
                  status={cards[a.id]?.status}
                  onOpen={() => onOpen(a.id)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Feed sync panel */}
      <div className="mt-8 rounded-2xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface))] p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[13px] font-semibold">Engineering blogs</p>
            <p className="mt-1 text-[11px] text-[rgb(var(--cu-text-3))]">
              {feedPosts.length} recent posts cached offline
            </p>
          </div>
          <button
            type="button"
            onClick={() => void sync()}
            disabled={syncing}
            className="flex items-center gap-1.5 rounded-lg bg-[rgb(var(--cu-accent)/0.12)] px-3 py-2 text-[11px] font-semibold text-[rgb(var(--cu-accent))] disabled:opacity-50"
          >
            <RefreshCw size={13} className={syncing ? "cu-spin" : ""} />
            {syncing ? "Syncing" : "Sync"}
          </button>
        </div>
        {syncNote && <p className="mt-2 text-[10px] text-[rgb(var(--cu-text-3))]">{syncNote}</p>}
        {aiError && (
          <p className="mt-3 rounded-lg bg-[rgb(var(--cu-danger)/0.07)] p-2.5 text-[10px] leading-relaxed text-[rgb(var(--cu-danger))]">
            {aiError}
          </p>
        )}
        {feedPosts.slice(0, 5).map((p) => (
          <div
            key={p.id}
            className="mt-3 flex items-start gap-2 border-t border-[rgb(var(--cu-line)/0.07)] pt-3"
          >
            <a
              href={p.link}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 flex-1 text-[11px] leading-snug text-[rgb(var(--cu-text-2))]"
            >
              <span className="cu-mono text-[9px] text-[rgb(var(--cu-accent))]">{p.source}</span>
              <span className="ml-2">{p.title}</span>
            </a>
            <button
              type="button"
              disabled={generatingId !== null}
              onClick={async () => {
                setGeneratingId(p.id);
                setAiError("");
                try {
                  const article = await buildArticleFromPost(aiSettings, p);
                  ingestArticle(article);
                  void haptic("notificationSuccess");
                  setSyncNote(`Generated deep dive: ${article.title}`);
                  onOpen(article.id);
                } catch (error) {
                  setAiError(
                    error instanceof Error ? error.message.slice(0, 300) : "Generation failed.",
                  );
                  void haptic("notificationWarning");
                } finally {
                  setGeneratingId(null);
                }
              }}
              className="flex shrink-0 items-center gap-1 rounded-lg border border-[rgb(var(--cu-accent)/0.3)] px-2 py-1.5 text-[9px] font-semibold text-[rgb(var(--cu-accent))] disabled:opacity-40"
            >
              {generatingId === p.id ? <Spinner className="h-3 w-3" /> : <Sparkles size={11} />}
              AI
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setActiveTab("settings")}
          className="mt-3 text-[10px] font-medium text-[rgb(var(--cu-text-3))] underline underline-offset-2"
        >
          Manage feeds in Settings
        </button>
      </div>
    </div>
  );
}
