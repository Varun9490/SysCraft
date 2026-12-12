"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronDown,
  ExternalLink,
  NotebookPen,
} from "lucide-react";
import { useMemo, useState } from "react";
import { ArchitectureCanvas } from "@/components/catchup/deepdive/ArchitectureCanvas";
import { FlowStepper } from "@/components/catchup/deepdive/FlowStepper";
import { NodeDetailSheet } from "@/components/catchup/deepdive/NodeDetailSheet";
import {
  cn,
  DifficultyDots,
  domainStyle,
  DOMAIN_SHORT,
  formatDate,
  RichText,
} from "@/components/catchup/ui/primitives";
import { useCatchUpStore } from "@/store/catchup/useCatchUpStore";
import { haptic } from "@/lib/catchup/native";
import type { ArticleSection } from "@/types/catchup";

function SectionBlock({
  section,
  open,
  onToggle,
}: {
  section: ArticleSection;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface))]">
      <button
        type="button"
        onClick={() => {
          void haptic("selection");
          onToggle();
        }}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
      >
        <h3 className="text-[14px] font-semibold tracking-[-0.01em]">{section.title}</h3>
        <motion.span animate={{ rotate: open ? 180 : 0 }}>
          <ChevronDown size={16} className="text-[rgb(var(--cu-text-3))]" />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="space-y-3 px-4 pb-4">
              {section.body.map((paragraph, i) => (
                <p
                  key={i}
                  className="text-[13px] leading-[1.75] text-[rgb(var(--cu-text-2))]"
                >
                  <RichText text={paragraph} />
                </p>
              ))}
              {section.bullets && section.bullets.length > 0 && (
                <ul className="mt-3 space-y-2 rounded-xl bg-[rgb(var(--cu-line)/0.035)] p-3.5">
                  {section.bullets.map((b, i) => (
                    <li
                      key={i}
                      className="flex gap-2.5 text-[12px] leading-relaxed text-[rgb(var(--cu-text-2))]"
                    >
                      <span className="cu-mono mt-[2px] text-[10px] text-[rgb(var(--cu-accent))]">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span>
                        <RichText text={b} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

export function DeepDiveView({
  articleId,
  onClose,
}: {
  articleId: string;
  onClose: () => void;
}) {
  const article = useCatchUpStore((s) => s.articles.find((a) => a.id === articleId));
  const card = useCatchUpStore((s) => s.cards[articleId]);
  const markLearned = useCatchUpStore((s) => s.markLearned);
  const saveArticle = useCatchUpStore((s) => s.saveArticle);
  const setNotes = useCatchUpStore((s) => s.setNotes);

  const [activeStep, setActiveStep] = useState(0);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(
    () => ({
      mechanics: true,
      tradeoffs: true,
      failures: true,
      patterns: true,
    }),
  );

  const inspectedData = useMemo(
    () => article?.diagram.nodes.find((n) => n.id === inspectedId)?.data ?? null,
    [article, inspectedId],
  );

  if (!article) return null;

  const status = card?.status ?? "unseen";

  return (
    <motion.div
      initial={{ x: "100%" }}
      animate={{ x: 0 }}
      exit={{ x: "100%" }}
      transition={{ type: "spring", stiffness: 300, damping: 34 }}
      className="absolute inset-0 z-50 flex flex-col bg-[rgb(var(--cu-bg))]"
    >
      {/* Header */}
      <header className="cu-safe-top shrink-0 border-b border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-bg)/0.9)] px-4 pb-3 pt-3 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to feed"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[rgb(var(--cu-line)/0.1)] text-[rgb(var(--cu-text-2))]"
          >
            <ArrowLeft size={17} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-medium text-[rgb(var(--cu-text-2))]">
              {article.sourceName}
            </p>
            <p className="cu-mono text-[9px] text-[rgb(var(--cu-text-3))]">
              {formatDate(article.publishedAt)} · {article.readMinutes} min read
            </p>
          </div>
          <span className="shrink-0 text-[rgb(var(--cu-text-3))]">
            <DifficultyDots level={article.difficulty} />
          </span>
        </div>
      </header>

      {/* Scrollable content */}
      <div className="cu-no-scrollbar min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-5 px-4 pb-8 pt-5">
          <div>
            <span
              className="inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em]"
              style={domainStyle(article.domain)}
            >
              {DOMAIN_SHORT[article.domain]}
            </span>
            <h1 className="mt-3 text-[27px] font-semibold leading-[1.16] tracking-[-0.025em]">
              {article.title}
            </h1>
            <p className="mt-3 text-[14px] leading-relaxed text-[rgb(var(--cu-text-2))]">
              {article.hook}
            </p>
          </div>

          {/* Problem & scale */}
          <div className="rounded-2xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface))] p-4">
            <p className="cu-mono text-[9px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--cu-accent))]">
              01 · Problem &amp; scale
            </p>
            <p className="mt-2.5 text-[13px] leading-relaxed text-[rgb(var(--cu-text-2))]">
              {article.scaleContext.summary}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {article.scaleContext.metrics.map((m) => (
                <div
                  key={m.label}
                  className="rounded-xl border border-[rgb(var(--cu-line)/0.07)] bg-[rgb(var(--cu-line)/0.035)] px-3 py-2.5"
                >
                  <p className="cu-mono text-[15px] font-semibold text-[rgb(var(--cu-accent))]">
                    {m.value}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[rgb(var(--cu-text-3))]">{m.label}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 border-l-2 border-[rgb(var(--cu-amber)/0.5)] pl-3">
              <p className="text-[12px] leading-relaxed text-[rgb(var(--cu-text-2))]">
                {article.scaleContext.failureContext}
              </p>
            </div>
          </div>

          {/* Architecture canvas */}
          <div>
            <div className="mb-2 flex items-baseline justify-between">
              <p className="cu-mono text-[9px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--cu-accent))]">
                02 · Architecture canvas
              </p>
              <span className="cu-mono text-[9px] text-[rgb(var(--cu-text-3))]">
                pinch · tap nodes · amber = bottleneck
              </span>
            </div>
            <ArchitectureCanvas
              diagram={article.diagram}
              activeStepIndex={activeStep}
              onInspect={(id) => {
                void haptic("impactMedium");
                setInspectedId(id);
              }}
            />
            <FlowStepper
              steps={article.diagram.steps}
              index={activeStep}
              onChange={setActiveStep}
            />
          </div>

          {/* Breakdown */}
          <div>
            <p className="cu-mono mb-2 text-[9px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--cu-accent))]">
              03 · Engineering breakdown
            </p>
            <div className="space-y-2.5">
              {article.sections.map((section) => (
                <SectionBlock
                  key={section.id}
                  section={section}
                  open={openSections[section.id] !== false}
                  onToggle={() =>
                    setOpenSections((prev) => ({
                      ...prev,
                      [section.id]: !(prev[section.id] !== false),
                    }))
                  }
                />
              ))}
            </div>
          </div>

          {/* Notes */}
          <div className="rounded-2xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface))]">
            <button
              type="button"
              onClick={() => setNotesOpen((v) => !v)}
              className="flex w-full items-center gap-2 px-4 py-3.5 text-left text-[13px] font-semibold"
            >
              <NotebookPen size={15} className="text-[rgb(var(--cu-accent))]" />
              Personal notes
              <ChevronDown
                size={15}
                className={cn(
                  "ml-auto text-[rgb(var(--cu-text-3))] transition-transform",
                  notesOpen && "rotate-180",
                )}
              />
            </button>
            <AnimatePresence initial={false}>
              {notesOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <textarea
                    value={card?.notes ?? ""}
                    onChange={(e) => setNotes(article.id, e.target.value)}
                    placeholder="What will you remember about this trade-off?"
                    rows={4}
                    className="mx-4 mb-4 w-[calc(100%-2rem)] resize-none rounded-xl border border-[rgb(var(--cu-line)/0.1)] bg-[rgb(var(--cu-line)/0.035)] p-3 text-[12px] leading-relaxed outline-none placeholder:text-[rgb(var(--cu-text-3))] focus:border-[rgb(var(--cu-accent)/0.4)]"
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Footer actions */}
      <div className="cu-safe-bottom shrink-0 border-t border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-bg)/0.94)] px-4 py-3 backdrop-blur-xl">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              markLearned(article.id);
              onClose();
            }}
            className={cn(
              "flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-[12px] font-semibold transition-transform active:scale-[0.98]",
              status === "learned"
                ? "bg-[rgb(var(--cu-accent)/0.12)] text-[rgb(var(--cu-accent))]"
                : "bg-[rgb(var(--cu-accent))] text-[rgb(var(--cu-bg))]",
            )}
          >
            <Check size={15} />
            {status === "learned" ? "Learned · in quiz pool" : "Mark learned & add to quiz"}
          </button>
          <button
            type="button"
            onClick={() => saveArticle(article.id)}
            aria-label="Save for deep dive"
            className={cn(
              "flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-xl border transition-colors",
              status === "saved"
                ? "border-[rgb(var(--cu-amber)/0.4)] bg-[rgb(var(--cu-amber)/0.12)] text-[rgb(var(--cu-amber))]"
                : "border-[rgb(var(--cu-line)/0.1)] text-[rgb(var(--cu-text-2))]",
            )}
          >
            <Bookmark size={16} fill={status === "saved" ? "currentColor" : "none"} />
          </button>
          <a
            href={article.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Read original article"
            className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--cu-line)/0.1)] text-[rgb(var(--cu-text-2))]"
          >
            <ExternalLink size={16} />
          </a>
        </div>
      </div>

      <NodeDetailSheet
        nodeId={inspectedId}
        data={inspectedData}
        onClose={() => setInspectedId(null)}
      />
    </motion.div>
  );
}
