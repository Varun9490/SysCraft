'use client';

import Link from "next/link";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { SPRING, useMotionSafety } from "@/components/ui/motion/primitives";
import { ArrowRight, Clock, Gauge, Layers, Wallet, X } from "@/components/ui/icons";
import { WorkspaceSkeleton } from "@/components/ui/WorkspaceSkeleton";
import { AnimatedSection, StaggerContainer, StaggerItem } from "@/components/ui/AnimatedSection";
import { DifficultyBadge, type LabDifficulty } from "@/components/ui/Badge";
import { GlowCard } from "@/components/ui/GlowCard";
import { CONTENT_SUMMARY } from "@/data/contentSummary";
import { GUIDED_LABS } from "@/data/guidedLabs";
import { getCompanyBrand } from "@/data/companyBrands";
import { formatRps, labCleanTitle, labExcerpt } from "@/data/labMeta";
import type { GuidedLab } from "@/types/challenges";
import { useLearningStore } from "@/store/useLearningStore";
import { PLATFORM_LABS } from "@/learning/platform/labCatalog";

const PLATFORM_LAB_BY_ID = new Map(PLATFORM_LABS.map((lab) => [lab.labId, lab]));

type Filter = "all" | LabDifficulty;

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All labs" },
  { id: "starter", label: "Starter" },
  { id: "standard", label: "Standard" },
  { id: "advanced", label: "Advanced" },
  { id: "staff_plus", label: "Staff+" },
];

/**
 * One geometry contract for the query boundary. Both the neutral Suspense
 * fallback and the resolved Labs catalogue consume these exact classes, so a
 * direct static-export visit cannot grow the document when the query resolves.
 * The fallback never reads GUIDED_LABS — only this count from the dependency-
 * free summary module — so no lab data is prerendered into the neutral state.
 */
const LABS_SHELL_CLASS = "relative";
const LABS_BACKDROP_CLASS =
  "pointer-events-none absolute inset-x-0 top-0 h-[420px] overflow-hidden";
const LABS_HERO_SECTION_CLASS = "section-container relative overflow-hidden pb-10 pt-16 md:pt-24";
// Fixed, not minimum: the section cap equals the reserved inner stack at every
// breakpoint, so live copy can never grow the query boundary.
//   <lg : 104 padding + 221 left + 32 grid gap + 72 filters = 429 -> 432
//   md  : 136 padding + 246 left + 32 grid gap + 72 filters = 486 -> 488
//   lg+ : 136 padding + max(246 left, 72 filters)          = 382 -> 384
const LABS_HERO_GEOMETRY_CLASS = "h-[432px] md:h-[488px] lg:h-[384px]";
const LABS_HERO_GRID_CLASS = "grid gap-8 lg:grid-cols-12 lg:items-end";
const LABS_HERO_EYEBROW_CLASS = "block h-[27px] overflow-hidden";
const LABS_HERO_TITLE_CLASS =
  "mt-6 h-[76px] overflow-hidden text-4xl font-semibold leading-[1.05] tracking-tighter text-content md:h-[101px] md:text-5xl";
const LABS_HERO_COPY_CLASS =
  "mt-5 line-clamp-3 h-[74px] overflow-hidden max-w-2xl text-[15px] leading-relaxed text-content-secondary";
const LABS_HERO_FILTERS_CLASS =
  "flex h-[72px] flex-wrap content-start items-start gap-2 overflow-hidden lg:col-span-5 lg:justify-end";
const LABS_CATALOGUE_SECTION_CLASS = "section-container pb-20 pt-6";
const LABS_GRID_CLASS = "grid gap-5 md:grid-cols-2";
const LABS_CARD_GEOMETRY_CLASS =
  "h-[460px] sm:h-[420px] md:h-[460px] lg:h-[420px] xl:h-[420px]";
const LABS_STATS_SECTION_CLASS =
  "mt-12 grid gap-y-6 rounded-2xl border border-line/70 bg-app/40 p-6 sm:grid-cols-4 sm:divide-x sm:divide-line/60";
// Live text is 28 + 4 + 16.5 = 48.5px; the skeleton uses the identical box.
const LABS_STATS_CHILD_CLASS = "h-[49px] sm:px-6 sm:first:pl-0 sm:last:pr-0";
const LABS_FALLBACK_CARD_COUNT = CONTENT_SUMMARY.labs;

/** Card copy is prose, so brief markup must never leak into the excerpt. */
function readableExcerpt(lab: GuidedLab): string {
  return labExcerpt(lab)
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * War Room is the live workspace with the existing IncidentArena opened on
 * mount — never a placeholder panel. The client-only dynamic boundary keeps
 * canvas/worker code out of static prerendering.
 */
const WarRoomWorkspace = dynamic(
  () => import("@/components/workspace/CleanWorkspaceShell").then((mod) => mod.default),
  {
    ssr: false,
    loading: () => <WorkspaceSkeleton label="Loading your war room…" />,
  },
);

function WarRoomAutoOpen() {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    let frame = 0;
    let attempts = 0;
    const open = () => {
      // The workspace listens for this event and opens its real arena panel.
      // Keep nudging until the dialog is mounted (the dynamic chunk may load
      // later), then stop so closing the arena is never overridden.
      if (document.querySelector('[role="dialog"][aria-label="Incident arena"]')) return;
      window.dispatchEvent(new CustomEvent("syscraft:open-panel", { detail: { panel: "arena" } }));
      attempts += 1;
      if (attempts < 600) frame = requestAnimationFrame(open);
    };
    frame = requestAnimationFrame(open);
    return () => cancelAnimationFrame(frame);
  }, []);
  return null;
}

function WarRoomView() {
  return (
    <div className="fixed inset-0 z-50 bg-ink">
      <WarRoomWorkspace />
      <WarRoomAutoOpen />
      <Link
        href="/labs"
        className="fixed bottom-4 right-4 z-[70] inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-app-overlay/95 px-3 py-1.5 text-[12px] font-medium text-content shadow-lift backdrop-blur transition-colors hover:border-brass/50"
      >
        <X size={13} />
        Exit war room
      </Link>
    </div>
  );
}

function LabsModeRouter() {
  const searchParams = useSearchParams();
  return searchParams.get("mode") === "war-room" ? <WarRoomView /> : <LabsIndex />;
}

/**
 * Static export cannot resolve `?mode=war-room` at prerender time. This query
 * fallback is neutral and content-free (no lab titles, excerpts, or data), but
 * it reserves exactly the resolved catalogue's box model: the same fixed hero
 * height with identical intrinsic left/filter stacks, the same 16-card
 * two-column grid with identical fixed card heights, and the same 49px stats
 * children. Swapping in `LabsIndex` therefore cannot expand the document.
 */
function LabsModeFallback() {
  return (
    <div className={LABS_SHELL_CLASS} role="status" aria-busy="true">
      <span className="sr-only">Loading labs…</span>
      <div aria-hidden="true" className={LABS_BACKDROP_CLASS}>
        <div className="line-grid absolute inset-0 opacity-30 [mask-image:radial-gradient(ellipse_60%_70%_at_50%_0%,black,transparent)]" />
      </div>

      <section className={`${LABS_HERO_SECTION_CLASS} ${LABS_HERO_GEOMETRY_CLASS}`}>
        <div className={LABS_HERO_GRID_CLASS}>
          <div className="lg:col-span-7">
            <div className={`${LABS_HERO_EYEBROW_CLASS} w-24 rounded-full bg-app-raised motion-safe:animate-pulse`} />
            <div
              className={`${LABS_HERO_TITLE_CLASS} block w-[min(28rem,90vw)] rounded-lg bg-app-raised motion-safe:animate-pulse`}
            />
            <div
              className={`${LABS_HERO_COPY_CLASS} block w-[min(36rem,90vw)] rounded-lg bg-app/70 motion-safe:animate-pulse`}
            />
          </div>
          <div className={LABS_HERO_FILTERS_CLASS} aria-hidden="true">
            {FILTERS.map((option) => (
              <div key={option.id} className="h-8 w-24 rounded-full bg-app-raised motion-safe:animate-pulse" />
            ))}
          </div>
        </div>
      </section>

      <section className={LABS_CATALOGUE_SECTION_CLASS}>
        <div className={LABS_GRID_CLASS} aria-hidden="true">
          {Array.from({ length: LABS_FALLBACK_CARD_COUNT }, (_, index) => (
            <div
              key={index}
              className={`${LABS_CARD_GEOMETRY_CLASS} rounded-2xl border border-line/60 bg-app/40 motion-safe:animate-pulse`}
            />
          ))}
        </div>
        <div className={LABS_STATS_SECTION_CLASS} aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className={LABS_STATS_CHILD_CLASS}>
              <div className="h-7 w-16 rounded bg-app-raised motion-safe:animate-pulse" />
              <div className="mt-1 h-4 w-20 rounded bg-app/70 motion-safe:animate-pulse" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function LabsPageContent() {
  return (
    <Suspense fallback={<LabsModeFallback />}>
      <LabsModeRouter />
    </Suspense>
  );
}

function LabsIndex() {
  const [filter, setFilter] = useState<Filter>("all");
  const { reduced } = useMotionSafety();
  const labProgress = useLearningStore((s) => s.labProgress);

  const labs = useMemo(
    () => (filter === "all" ? GUIDED_LABS : GUIDED_LABS.filter((lab) => lab.difficulty === filter)),
    [filter],
  );

  return (
    <div className={LABS_SHELL_CLASS}>
      <div aria-hidden="true" className={LABS_BACKDROP_CLASS}>
        <div className="line-grid absolute inset-0 opacity-30 [mask-image:radial-gradient(ellipse_60%_70%_at_50%_0%,black,transparent)]" />
      </div>

      <section className={`${LABS_HERO_SECTION_CLASS} ${LABS_HERO_GEOMETRY_CLASS}`}>
        <div className={LABS_HERO_GRID_CLASS}>
        <AnimatedSection className="lg:col-span-7">
          <span className={`eyebrow ${LABS_HERO_EYEBROW_CLASS}`}>Hands-on labs</span>
          <h1 className={LABS_HERO_TITLE_CLASS}>
            Design real systems,
            <br />
            from a blank canvas
          </h1>
          <p className={LABS_HERO_COPY_CLASS}>
            Sixteen labs modeled on the architectures behind products you use every day. Each one is graded
            automatically against latency SLOs, error budgets, cost ceilings, and topology rules.
          </p>
        </AnimatedSection>

        <AnimatedSection delay={0.12} className={LABS_HERO_FILTERS_CLASS}>
          {FILTERS.map((option) => {
            const active = filter === option.id;
            const count =
              option.id === "all" ? GUIDED_LABS.length : GUIDED_LABS.filter((lab) => lab.difficulty === option.id).length;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => setFilter(option.id)}
                className={`relative h-8 rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors ${
                  active ? "text-ink" : "text-content-secondary hover:text-content"
                }`}
              >
                {active &&
                  (reduced ? (
                    <span className="absolute inset-0 rounded-full bg-brass" />
                  ) : (
                    <motion.span
                      layoutId="labs-filter-pill"
                      className="absolute inset-0 rounded-full bg-brass"
                      transition={SPRING.snap}
                    />
                  ))}
                <span className="relative">
                  {option.label}
                  <span className={`ml-1.5 text-[11px] tabular-nums ${active ? "text-ink/70" : "text-content-tertiary"}`}>
                    {count}
                  </span>
                </span>
              </button>
            );
          })}
        </AnimatedSection>
        </div>
      </section>

      <section className={LABS_CATALOGUE_SECTION_CLASS}>
        <StaggerContainer key={filter} className={LABS_GRID_CLASS}>
          {labs.map((lab) => {
            const brand = getCompanyBrand(lab.id);
            const challenge = PLATFORM_LAB_BY_ID.get(lab.id);
            const progress = labProgress[lab.id];
            const completed = Boolean(progress && progress.bestScore > 0);
            const stageCount = lab.stages.length;

            return (
              <StaggerItem key={lab.id} className="h-full">
                <GlowCard className="h-full" glowColor={brand.soft}>
                  <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px]" style={{ backgroundColor: brand.color }} />
                  <Link
                    href={`/labs/${lab.id}`}
                    className={`flex flex-col p-6 ${LABS_CARD_GEOMETRY_CLASS}`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[14px] font-semibold tracking-tight" style={{ color: brand.color }}>
                        {brand.company}
                      </span>
                      <div className="flex items-center gap-2">
                        {completed && (
                          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-emerald-300">
                            Best {progress.bestScore}/100
                          </span>
                        )}
                        <DifficultyBadge difficulty={lab.difficulty} />
                      </div>
                    </div>

                    <h2 className="mt-3 line-clamp-2 text-lg font-semibold tracking-tight text-zinc-100">{labCleanTitle(lab)}</h2>
                    <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-zinc-400">{readableExcerpt(lab)}</p>
                    {challenge ? (
                      <div className="mt-4 rounded-xl border border-line bg-app/60 p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-brass">Challenge focus</p>
                        <p className="mt-1.5 line-clamp-3 text-[12px] leading-relaxed text-content-secondary">{challenge.goal}</p>
                        <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-content-tertiary">
                          <span className="font-medium text-content-secondary">Hardening:</span> {challenge.securityAngle}
                        </p>
                      </div>
                    ) : null}

                    <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] tabular-nums text-zinc-400">
                        <Clock size={12} className="text-zinc-500" />
                        {lab.estimatedMinutes} min
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] tabular-nums text-zinc-400">
                        <Gauge size={12} className="text-zinc-500" />
                        {formatRps(lab.targetRps)}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] tabular-nums text-zinc-400">
                        <Layers size={12} className="text-zinc-500" />
                        p99 {lab.sloP99Ms}ms
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] tabular-nums text-zinc-400">
                        <Wallet size={12} className="text-zinc-500" />
                        ${lab.budgetUsdPerHour}/hr
                      </span>
                    </div>

                    <div className="mt-auto flex items-center justify-between pt-5">
                      <span className="text-[11px] uppercase tracking-[0.14em] text-zinc-500">{stageCount} stages</span>
                      <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-zinc-200 transition-colors group-hover:text-sky-300">
                        Start designing
                        <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </Link>
                </GlowCard>
              </StaggerItem>
            );
          })}
        </StaggerContainer>

        <AnimatedSection delay={0.1} className={LABS_STATS_SECTION_CLASS}>
          {[
            { label: "Total labs", value: `${GUIDED_LABS.length}` },
            { label: "Avg. duration", value: `${Math.round(GUIDED_LABS.reduce((s, l) => s + l.estimatedMinutes, 0) / GUIDED_LABS.length)} min` },
            { label: "Starter labs", value: `${GUIDED_LABS.filter((l) => l.difficulty === "starter").length}` },
            { label: "Staff+ challenges", value: `${GUIDED_LABS.filter((l) => l.difficulty === "staff_plus").length}` },
          ].map((stat) => (
            <div key={stat.label} className={LABS_STATS_CHILD_CLASS}>
              <p className="text-xl font-semibold tabular-nums tracking-tight text-content">{stat.value}</p>
              <p className="mt-1 text-[11px] uppercase tracking-[0.14em] text-content-tertiary">{stat.label}</p>
            </div>
          ))}
        </AnimatedSection>
      </section>
    </div>
  );
}
