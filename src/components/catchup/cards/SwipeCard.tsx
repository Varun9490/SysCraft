"use client";

import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { ArrowLeft, ArrowRight, ArrowUpRight, Boxes } from "lucide-react";
import { useRef, useState } from "react";
import {
  cn,
  DifficultyDots,
  domainStyle,
  DOMAIN_SHORT,
  formatDate,
} from "@/components/catchup/ui/primitives";
import type { Article } from "@/types/catchup";

function PatternGlyph() {
  return (
    <svg width="30" height="22" viewBox="0 0 30 22" fill="none" aria-hidden="true">
      <rect x="1" y="8" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <rect x="12" y="2" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <rect x="12" y="14" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <rect x="23" y="8" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <path
        d="M7 11h2.5M14.5 8V5M14.5 14v3M18.5 11H23"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeDasharray="2 2"
      />
    </svg>
  );
}

export function SwipeCard({
  article,
  onSwipe,
  onOpen,
  depth = 0,
}: {
  article: Article;
  onSwipe: (direction: "left" | "right") => void;
  onOpen: () => void;
  depth?: number;
}) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-320, 0, 320], [-13, 0, 13]);
  const rightOpacity = useTransform(x, [40, 150], [0, 1]);
  const leftOpacity = useTransform(x, [-150, -40], [1, 0]);
  const glow = useTransform(x, [-160, 0, 160], [0, 0, 1]);
  const [busy, setBusy] = useState(false);
  // Framer's onTap can still fire after a completed drag. Track it explicitly
  // so a swipe never opens the deep dive and steals the Undo target.
  const didDrag = useRef(false);

  function commit(direction: "left" | "right") {
    if (busy) return;
    setBusy(true);
    const target = direction === "right" ? 620 : -620;
    void animate(x, target, { duration: 0.26, ease: [0.22, 1, 0.36, 1] }).then(() => {
      onSwipe(direction);
      setBusy(false);
    });
  }

  return (
    <motion.article
      drag={depth === 0 && !busy ? "x" : false}
      dragDirectionLock
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.62}
      style={{
        x: depth === 0 ? x : 0,
        rotate: depth === 0 ? rotate : 0,
        zIndex: 10 - depth,
        y: depth * 9,
        scale: 1 - depth * 0.035,
      }}
      onDragStart={() => {
        didDrag.current = true;
      }}
      onDragEnd={(_, info) => {
        // Keep Android's edge-back gesture untouched.
        if (
          typeof window !== "undefined" &&
          (info.point.x < 26 || info.point.x > window.innerWidth - 26)
        ) {
          window.setTimeout(() => {
            didDrag.current = false;
          }, 320);
          return;
        }
        const passed = info.offset.x > 110 || info.velocity.x > 620;
        const failed = info.offset.x < -110 || info.velocity.x < -620;
        window.setTimeout(() => {
          didDrag.current = false;
        }, 320);
        if (passed) commit("right");
        else if (failed) commit("left");
      }}
      onTap={() => {
        if (depth !== 0 || busy || didDrag.current || Math.abs(x.get()) > 8) return;
        onOpen();
      }}
      whileTap={depth === 0 ? { scale: 0.985 } : undefined}
      initial={{ opacity: 0, y: 18, scale: 0.96 }}
      animate={{ opacity: 1, y: depth * 9, scale: 1 - depth * 0.035 }}
      exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.18 } }}
      transition={{ type: "spring", stiffness: 380, damping: 34 }}
      className={cn(
        "absolute inset-x-0 top-0 flex h-full select-none flex-col overflow-hidden rounded-[22px] border border-[rgb(var(--cu-line)/0.10)] bg-[rgb(var(--cu-surface))] p-5 shadow-[0_30px_70px_-34px_rgba(0,0,0,0.9)]",
        depth > 0 && "pointer-events-none",
      )}
      aria-label={`${article.title}. Swipe right to mark learned, left to save, tap to break it down.`}
    >
      {/* Swipe intent overlays */}
      <motion.div
        style={{ opacity: depth === 0 ? rightOpacity : 0 }}
        className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-br from-[rgb(var(--cu-accent)/0.22)] to-transparent"
      />
      <motion.div
        style={{ opacity: depth === 0 ? leftOpacity : 0 }}
        className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-tl from-[rgb(var(--cu-amber)/0.16)] to-transparent"
      />
      <motion.div
        style={{ opacity: depth === 0 ? glow : 0 }}
        className="pointer-events-none absolute -inset-1 z-0 blur-xl"
        data-aria-hidden="true"
      />

      <div className="relative z-20 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[rgb(var(--cu-line)/0.07)] text-[10px] font-bold text-[rgb(var(--cu-text-2))]">
            {article.sourceName.slice(0, 1)}
          </span>
          <span className="truncate text-[11px] font-medium text-[rgb(var(--cu-text-2))]">
            {article.sourceName}
          </span>
          <span className="text-[11px] text-[rgb(var(--cu-text-3))]">·</span>
          <span className="shrink-0 text-[11px] text-[rgb(var(--cu-text-3))]">
            {formatDate(article.publishedAt)}
          </span>
        </div>
        <DifficultyDots level={article.difficulty} />
      </div>

      <div className="relative z-20 mt-5">
        <span
          className="inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em]"
          style={domainStyle(article.domain)}
        >
          {DOMAIN_SHORT[article.domain]}
        </span>
      </div>

      <h2 className="relative z-20 mt-4 text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-[rgb(var(--cu-text))]">
        {article.title}
      </h2>

      <p className="relative z-20 mt-3 text-[14px] leading-relaxed text-[rgb(var(--cu-text-2))]">
        {article.hook}
      </p>

      <div className="relative z-20 mt-auto">
        <div className="flex items-center gap-3 rounded-xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-line)/0.035)] px-3.5 py-3">
          <span className="cu-accent-text">
            <PatternGlyph />
          </span>
          <div className="min-w-0">
            <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-[rgb(var(--cu-text-3))]">
              Primary pattern
            </p>
            <p className="cu-mono truncate text-[12px] text-[rgb(var(--cu-text))]">
              {article.primaryPattern}
            </p>
          </div>
          <ArrowUpRight size={15} className="ml-auto shrink-0 text-[rgb(var(--cu-text-3))]" />
        </div>

        <div className="mt-3 flex items-center justify-between text-[10px] font-medium">
          <span className="flex items-center gap-1.5 text-[rgb(var(--cu-amber))]">
            <ArrowLeft size={12} /> Save
          </span>
          <span className="text-[rgb(var(--cu-text-3))]">tap to break it down</span>
          <span className="flex items-center gap-1.5 text-[rgb(var(--cu-accent))]">
            Learned <ArrowRight size={12} />
          </span>
        </div>
      </div>

      <motion.div
        style={{ opacity: depth === 0 ? rightOpacity : 0 }}
        className="pointer-events-none absolute left-5 top-6 z-30 -rotate-12 rounded-lg border-2 border-[rgb(var(--cu-accent))] px-3 py-1 text-sm font-bold uppercase tracking-widest text-[rgb(var(--cu-accent))]"
      >
        Caught up
      </motion.div>
      <motion.div
        style={{ opacity: depth === 0 ? leftOpacity : 0 }}
        className="pointer-events-none absolute right-5 top-6 z-30 rotate-12 rounded-lg border-2 border-[rgb(var(--cu-amber))] px-3 py-1 text-sm font-bold uppercase tracking-widest text-[rgb(var(--cu-amber))]"
      >
        Saved
      </motion.div>
      <span className="sr-only">
        <Boxes /> {article.patterns.map((p) => p.label).join(", ")}
      </span>
    </motion.article>
  );
}
