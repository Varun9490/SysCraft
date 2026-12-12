"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { cn, DOMAIN_SHORT } from "@/components/catchup/ui/primitives";
import { CompletionState } from "@/components/catchup/cards/CompletionState";
import { SwipeCard } from "@/components/catchup/cards/SwipeCard";
import {
  dueCount,
  useCatchUpStore,
  type LastAction,
} from "@/store/catchup/useCatchUpStore";
import { SYSTEM_DOMAINS, type SystemDomain } from "@/types/catchup";

export function CatchUpFeed({ onOpen }: { onOpen: (id: string) => void }) {
  const articles = useCatchUpStore((s) => s.articles);
  const cards = useCatchUpStore((s) => s.cards);
  const filterDomain = useCatchUpStore((s) => s.filterDomain);
  const lastAction = useCatchUpStore((s) => s.lastAction);
  const setFilterDomain = useCatchUpStore((s) => s.setFilterDomain);
  const swipe = useCatchUpStore((s) => s.swipe);
  const undoSwipe = useCatchUpStore((s) => s.undoSwipe);
  const resetDeck = useCatchUpStore((s) => s.resetDeck);
  const startQuiz = useCatchUpStore((s) => s.startQuiz);
  const due = useCatchUpStore(dueCount);

  const availableDomains = useMemo(() => {
    const set = new Set(articles.map((a) => a.domain));
    return SYSTEM_DOMAINS.filter((d) => set.has(d));
  }, [articles]);

  const filtered = useMemo(
    () =>
      filterDomain === "All"
        ? articles
        : articles.filter((a) => a.domain === filterDomain),
    [articles, filterDomain],
  );

  const remaining = useMemo(
    () => filtered.filter((a) => !cards[a.id]),
    [filtered, cards],
  );

  const learnedCount = useMemo(
    () => Object.values(cards).filter((c) => c.status === "learned").length,
    [cards],
  );

  const [hiddenAction, setHiddenAction] = useState<LastAction | null>(null);
  const showUndo = Boolean(lastAction && hiddenAction !== lastAction);
  useEffect(() => {
    if (!lastAction || hiddenAction === lastAction) return;
    const t = window.setTimeout(() => setHiddenAction(lastAction), 4200);
    return () => window.clearTimeout(t);
  }, [lastAction, hiddenAction]);

  const progress = filtered.length
    ? ((filtered.length - remaining.length) / filtered.length) * 100
    : 100;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Progress + filters */}
      <div className="shrink-0 px-4 pb-2 pt-3">
        <div className="flex items-baseline justify-between">
          <p className="text-[11px] font-medium tracking-wide text-[rgb(var(--cu-text-2))]">
            <span className="cu-mono cu-accent-text text-[13px] font-semibold">
              {remaining.length}
            </span>{" "}
            of {filtered.length} left to catch up
          </p>
          <p className="cu-mono text-[10px] text-[rgb(var(--cu-text-3))]">
            {Math.round(progress)}%
          </p>
        </div>
        <div className="mt-2 h-[3px] overflow-hidden rounded-full bg-[rgb(var(--cu-line)/0.08)]">
          <motion.div
            className="h-full rounded-full bg-[rgb(var(--cu-accent))]"
            animate={{ width: `${progress}%` }}
            transition={{ type: "spring", stiffness: 180, damping: 26 }}
          />
        </div>

        <div className="cu-no-scrollbar -mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1">
          {(["All", ...availableDomains] as Array<SystemDomain | "All">).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setFilterDomain(d)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-[10px] font-semibold tracking-wide transition-colors",
                filterDomain === d
                  ? "border-[rgb(var(--cu-accent)/0.4)] bg-[rgb(var(--cu-accent)/0.12)] text-[rgb(var(--cu-accent))]"
                  : "border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface-2))] text-[rgb(var(--cu-text-3))]",
              )}
            >
              {d === "All" ? "All" : DOMAIN_SHORT[d]}
            </button>
          ))}
        </div>
      </div>

      {/* Card stack */}
      <div className="relative mx-4 min-h-0 flex-1">
        <AnimatePresence mode="popLayout">
          {remaining.length === 0 ? (
            <motion.div
              key="complete"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0"
            >
              <CompletionState
                learnedCount={learnedCount}
                dueCount={due}
                onQuiz={() => startQuiz(6)}
                onReset={resetDeck}
              />
            </motion.div>
          ) : (
            remaining.slice(0, 3).map((article, index) => (
              <SwipeCard
                key={article.id}
                article={article}
                depth={index}
                onSwipe={(direction) => swipe(article.id, direction)}
                onOpen={() => onOpen(article.id)}
              />
            ))
          )}
        </AnimatePresence>
      </div>

      {/* Undo */}
      <div className="pointer-events-none relative h-12 shrink-0">
        <AnimatePresence>
          {showUndo && lastAction && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 12, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 380, damping: 28 }}
              onClick={() => undoSwipe()}
              className="pointer-events-auto absolute left-1/2 top-1 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[rgb(var(--cu-line)/0.12)] bg-[rgb(var(--cu-surface-3))] px-4 py-2 text-[11px] font-semibold shadow-lg"
            >
              <Undo2 size={14} className="text-[rgb(var(--cu-accent))]" />
              Undo {lastAction.type === "learned" ? "learned" : "saved"}
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
