'use client';

import Link from "next/link";
import { useEffect, useMemo } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight } from "@/components/ui/icons";
import { AnimatedCounter, ScrollReveal } from "@/components/ui/interactive";
import { findLessonSummaryById, TRACK_SUMMARIES } from "@/data/platformCatalog";
import { useLearnerPlatformStore } from "@/store/useLearnerPlatformStore";

/** Presentational labels; counts and ordering come from the catalog. */
const TRACK_TITLES = [
  "Foundations",
  "Distributed systems",
  "Case studies",
  "AI engineering",
  "LLM inference",
  "ML math",
  "Backend & cloud",
] as const;

const TRACK_BLURBS = [
  "One server, then the first cracks: queues, caches, and the latency budget.",
  "Replication, consensus, partitions, and the cost of agreement.",
  "Familiar products rebuilt from constraints rather than diagrams.",
  "Tokens, context, retrieval, and the boundaries an LLM cannot cross.",
  "Batching, KV cache, admission control, and the shape of a token bill.",
  "The notation, vectors, and probability behind the model cards.",
  "Deployment shapes, clusters, queues, and operational guardrails.",
] as const;

const TRACK_CARDS = TRACK_SUMMARIES.map((track, index) => ({
  slug: track.slug,
  title: TRACK_TITLES[index] ?? track.title,
  blurb: TRACK_BLURBS[index] ?? track.summary,
  lessons: track.lessonIds.length,
}));

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * The curriculum as a printed table of contents: numbered rows, a rule between
 * entries, and progress drawn as a hairline instead of a card chrome.
 */
export function TrackShowcase() {
  const reducedMotion = useReducedMotion() === true;
  const hydrate = useLearnerPlatformStore((state) => state.hydrate);
  const completedLessons = useLearnerPlatformStore((state) => state.completedLessons);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // The lightweight catalog resolves completions synchronously; no dynamic
  // import of the full narrative registry is needed on the landing route.
  const completedByTrack = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const lessonId of completedLessons) {
      const lesson = findLessonSummaryById(lessonId);
      if (lesson) counts[lesson.trackId] = (counts[lesson.trackId] ?? 0) + 1;
    }
    return counts;
  }, [completedLessons]);

  return (
    <section className="section-container py-20 md:py-24">
      <ScrollReveal>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="kicker">Seven tracks</span>
            <h2 className="mt-4 max-w-2xl text-balance font-display text-[clamp(1.9rem,3.4vw,2.75rem)] leading-[1.08] text-content">
              A path through the ideas, in the order you will need them.
            </h2>
          </div>
          <Link
            href="/paths"
            className="group inline-flex items-center gap-2 border-b border-line-strong pb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-content-secondary transition-colors hover:border-brass hover:text-brass"
          >
            All paths
            <ArrowRight size={13} className="transition-transform duration-300 group-hover:translate-x-1" />
          </Link>
        </div>
      </ScrollReveal>

      <ol className="mt-10 border-t border-line/70">
        {TRACK_CARDS.map((track, index) => {
          const done = Math.min(track.lessons, completedByTrack?.[track.slug] ?? 0);
          const percent = track.lessons === 0 ? 0 : Math.round((done / track.lessons) * 100);
          return (
            <li key={track.slug}>
              <ScrollReveal delay={index * 0.04} y={14} blur={0}>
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

                  <h3 className="font-display text-[22px] leading-tight tracking-tight text-content transition-colors group-hover:text-brass-bright md:col-span-3 md:text-[24px]">
                    {track.title}
                  </h3>

                  <p className="max-w-md text-[13px] leading-relaxed text-content-secondary md:col-span-5">
                    {track.blurb}
                  </p>

                  <div className="flex items-center gap-4 md:col-span-3">
                    <div className="min-w-0 flex-1">
                      <div className="h-px w-full bg-line/80" aria-hidden="true">
                        <motion.div
                          className="h-px bg-brass"
                          initial={reducedMotion ? { width: `${percent}%` } : { width: 0 }}
                          whileInView={{ width: `${percent}%` }}
                          viewport={{ once: true, margin: "-40px" }}
                          transition={
                            reducedMotion
                              ? { duration: 0 }
                              : { duration: 0.9, delay: index * 0.03, ease: EASE }
                          }
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-3 font-mono text-[9px] uppercase tracking-[0.14em] text-content-tertiary">
                        <AnimatedCounter to={percent} suffix="% complete" />
                        <span className="tabular-nums">{track.lessons} lessons</span>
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
    </section>
  );
}
