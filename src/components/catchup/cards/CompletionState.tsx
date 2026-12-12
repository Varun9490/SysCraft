"use client";

import { motion } from "framer-motion";
import { Check, RotateCcw, Sparkles } from "lucide-react";

export function CompletionState({
  learnedCount,
  dueCount,
  onQuiz,
  onReset,
}: {
  learnedCount: number;
  dueCount: number;
  onQuiz: () => void;
  onReset: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 26 }}
      className="flex h-full flex-col items-center justify-center px-6 text-center"
    >
      <div className="relative mb-8">
        <motion.span
          className="absolute -inset-6 rounded-full bg-[rgb(var(--cu-accent)/0.10)] blur-2xl"
          animate={{ opacity: [0.4, 0.9, 0.4], scale: [0.9, 1.1, 0.9] }}
          transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.div
          initial={{ scale: 0.4, rotate: -30 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 240, damping: 18, delay: 0.1 }}
          className="relative flex h-24 w-24 items-center justify-center rounded-full border border-[rgb(var(--cu-accent)/0.35)] bg-[rgb(var(--cu-accent)/0.10)] text-[rgb(var(--cu-accent))]"
        >
          <motion.span
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: 0.35, type: "spring", stiffness: 300, damping: 18 }}
          >
            <Check size={44} strokeWidth={1.6} />
          </motion.span>
        </motion.div>
      </div>

      <p className="cu-mono text-[10px] font-semibold uppercase tracking-[0.22em] text-[rgb(var(--cu-accent))]">
        Zero inbox
      </p>
      <h2 className="mt-3 text-[28px] font-semibold tracking-[-0.02em]">
        You&apos;re all caught up.
      </h2>
      <p className="mt-3 max-w-[300px] text-[14px] leading-relaxed text-[rgb(var(--cu-text-2))]">
        {learnedCount > 0
          ? `${learnedCount} article${learnedCount === 1 ? "" : "s"} added to your revision pool. Retention comes from recall, not rereading.`
          : "Fresh cards appear when you sync your feeds. In the meantime, revisit what you already learned."}
      </p>

      {dueCount > 0 && (
        <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-[rgb(var(--cu-accent)/0.10)] px-3 py-1.5 text-[11px] font-medium text-[rgb(var(--cu-accent))]">
          <Sparkles size={13} /> {dueCount} concept{dueCount === 1 ? "" : "s"} due for review
        </p>
      )}

      <button
        type="button"
        onClick={onQuiz}
        className="mt-9 flex w-full max-w-[300px] items-center justify-center gap-2 rounded-xl bg-[rgb(var(--cu-accent))] px-5 py-3.5 text-[14px] font-semibold text-[rgb(var(--cu-bg))] transition-transform active:scale-[0.98]"
      >
        <Sparkles size={16} /> Quick revision quiz
      </button>
      <button
        type="button"
        onClick={onReset}
        className="mt-3 flex items-center gap-2 px-4 py-2 text-[12px] font-medium text-[rgb(var(--cu-text-3))] transition-colors hover:text-[rgb(var(--cu-text-2))]"
      >
        <RotateCcw size={13} /> Reopen this deck
      </button>
    </motion.div>
  );
}
