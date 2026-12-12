'use client';

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BookOpen, Clock } from "@/components/ui/icons";
import { AnimatedCounter } from "@/components/ui/interactive/AnimatedCounter";
import { ScrollReveal } from "@/components/ui/interactive/ScrollReveal";
import {
  findLessonSummaryById,
  parseResumeLessonId,
  TRACK_SUMMARIES,
  type TrackAccent,
} from "@/data/platformCatalog";
import { useLearnerPlatformStore } from "@/store/useLearnerPlatformStore";

/**
 * View-only projection shared with the palette, landing counters, and storage.
 * `src/content/platform/registry.ts` remains the source of truth for the full
 * curriculum; the index route only needs the small summary module.
 */
const PATH_CATALOG = TRACK_SUMMARIES.map((track) => ({
  slug: track.slug,
  title: track.title,
  summary: track.summary,
  accent: track.accent,
  lessonIds: track.lessonIds,
  minutes: track.minutes,
  href: track.href,
}));

/**
 * Category colours are decorative only (a dot). The track slug is normal-size
 * text and uses the theme-aware semantic token instead, clearing WCAG AA in
 * both schemes.
 */
const ACCENT: Record<TrackAccent, { dot: string }> = {
  emerald: { dot: "bg-emerald-400" },
  amber: { dot: "bg-amber-400" },
  rose: { dot: "bg-rose-400" },
  indigo: { dot: "bg-indigo-400" },
  cyan: { dot: "bg-cyan-400" },
};

export function PathsIndex() {
  const completedLessons = useLearnerPlatformStore((s) => s.completedLessons);
  const hydrate = useLearnerPlatformStore((s) => s.hydrate);
  // `?resume=<lesson id>` is resolved locally from the lightweight catalog.
  // Reading it in an effect keeps static prerendering free of browser globals
  // and avoids a server round-trip just to follow the resume fallback.
  const [resumeSearch, setResumeSearch] = useState<string | null>(null);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncSearch = () => setResumeSearch(window.location.search || "");
    syncSearch();
    window.addEventListener("popstate", syncSearch);
    return () => window.removeEventListener("popstate", syncSearch);
  }, []);

  const completedSet = useMemo(() => new Set(completedLessons), [completedLessons]);
  const resumeLesson = useMemo(() => {
    const id = resumeSearch === null ? null : parseResumeLessonId(resumeSearch);
    return id === null ? null : findLessonSummaryById(id) ?? null;
  }, [resumeSearch]);

  return (
    <main className="mx-auto w-full max-w-7xl px-5 pb-24 pt-12 sm:px-8">
      <header className="max-w-3xl" data-cursor="read">
        <p className="kicker">Seven guided tracks</p>
        <h1 className="mt-4 text-balance font-display text-[clamp(2.4rem,5vw,3.6rem)] leading-[1.02] tracking-[-0.025em] text-content">
          Learning paths
        </h1>
        <p className="mt-5 max-w-2xl text-[15px] leading-relaxed text-content-secondary">
          Each track pairs a story with the engineering underneath it. Read at your own pace, then take
          the same idea to the canvas to run it under load. Everything is saved locally in this browser.
        </p>
      </header>

      {resumeLesson ? (
        <div
          className="mt-9 flex flex-wrap items-center justify-between gap-4 border-y border-brass/35 py-4"
          data-cursor="read"
        >
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-brass">
              Pick up where you left off
            </p>
            <p className="mt-1 truncate font-display text-[17px] text-content">{resumeLesson.title}</p>
          </div>
          <Link
            href={resumeLesson.href}
            className="inline-flex items-center gap-2 bg-brass px-4 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-ink transition-colors hover:bg-brass-bright"
          >
            Resume lesson
            <ArrowRight size={13} />
          </Link>
        </div>
      ) : null}

      <ol className="mt-10 border-t border-line/70">
        {PATH_CATALOG.map((track, index) => {
          const total = track.lessonIds.length;
          const completed = track.lessonIds.filter((id) => completedSet.has(id)).length;
          const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
          const accent = ACCENT[track.accent];

          return (
            <li key={track.slug}>
              <ScrollReveal delay={index * 0.04}>
                <Link
                  href={`/paths/${track.slug}`}
                  className="group grid items-baseline gap-x-6 gap-y-3 border-b border-line/70 py-6 transition-colors hover:bg-app/25 md:grid-cols-12 md:py-7"
                >
                  <span
                    aria-hidden="true"
                    className="font-mono text-[10px] tabular-nums tracking-[0.14em] text-content-tertiary md:col-span-1"
                  >
                    {String(index + 1).padStart(2, "0")}
                  </span>

                  <div className="md:col-span-3">
                    <h2 className="flex items-center gap-2.5 font-display text-[23px] leading-tight tracking-tight text-content transition-colors group-hover:text-brass-bright">
                      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${accent.dot}`} />
                      {track.title}
                    </h2>
                    <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-content-tertiary">
                      {track.slug}
                    </p>
                  </div>

                  <p className="max-w-md text-[13px] leading-relaxed text-content-secondary md:col-span-4" data-cursor="read">
                    {track.summary}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[9px] uppercase tracking-[0.14em] text-content-tertiary md:col-span-2">
                    <span className="inline-flex items-center gap-1.5">
                      <BookOpen size={12} /> {total} lessons
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock size={12} /> {track.minutes} min
                    </span>
                  </div>

                  <div className="flex items-center gap-4 md:col-span-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between font-mono text-[9px] uppercase tracking-[0.14em] text-content-tertiary">
                        <span className="text-content-secondary">
                          {completed}/{total}
                        </span>
                        <AnimatedCounter to={percent} suffix="%" />
                      </div>
                      <div className="mt-1.5 h-px w-full bg-line/80">
                        <div className={`h-px ${accent.dot}`} style={{ width: `${percent}%` }} />
                      </div>
                    </div>
                    <ArrowRight
                      size={14}
                      aria-hidden="true"
                      className="shrink-0 -translate-x-1 text-brass opacity-0 transition-[transform,opacity] duration-300 group-hover:translate-x-0 group-hover:opacity-100"
                    />
                  </div>
                </Link>
              </ScrollReveal>
            </li>
          );
        })}
      </ol>

      <div className="mt-10 flex flex-wrap items-baseline justify-between gap-4" data-cursor="read">
        <p className="max-w-xl text-[13px] leading-relaxed text-content-secondary">
          Want to build instead of read? The canvas and challenge labs are always open when you want to
          move from reading to building.
        </p>
        <div className="flex gap-5">
          <Link
            href="/labs"
            className="border-b border-line-strong pb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-content-secondary transition-colors hover:border-brass hover:text-brass"
          >
            Browse labs
          </Link>
          <Link
            href="/canvas"
            className="border-b border-brass/60 pb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-brass transition-colors hover:text-brass-bright"
          >
            Open canvas
          </Link>
        </div>
      </div>
    </main>
  );
}
