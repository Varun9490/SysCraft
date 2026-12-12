"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/components/catchup/ui/primitives";
import type { FlowStep } from "@/types/catchup";

export function FlowStepper({
  steps,
  index,
  onChange,
}: {
  steps: FlowStep[];
  index: number;
  onChange: (index: number) => void;
}) {
  const [playing, setPlaying] = useState(false);
  const step = steps[index];

  useEffect(() => {
    if (!playing || steps.length === 0) return;
    const timer = window.setInterval(() => {
      onChange((index + 1) % steps.length);
    }, 2400);
    return () => window.clearInterval(timer);
  }, [playing, index, steps.length, onChange]);

  if (!step) return null;

  return (
    <div className="mt-3 rounded-xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface-2))] p-3.5">
      <div className="flex items-center gap-2">
        <span className="cu-mono text-[9px] font-bold uppercase tracking-[0.14em] text-[rgb(var(--cu-accent))]">
          Step {index + 1}/{steps.length}
        </span>
        <div className="flex flex-1 items-center gap-1">
          {steps.map((s, i) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Go to step ${i + 1}`}
              onClick={() => {
                setPlaying(false);
                onChange(i);
              }}
              className={cn(
                "h-[3px] flex-1 rounded-full transition-colors",
                i <= index ? "bg-[rgb(var(--cu-accent))]" : "bg-[rgb(var(--cu-line)/0.12)]",
              )}
            />
          ))}
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={step.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className="mt-2.5 min-h-[58px]"
        >
          <p className="text-[13px] font-semibold text-[rgb(var(--cu-text))]">{step.title}</p>
          <p className="mt-1 text-[12px] leading-relaxed text-[rgb(var(--cu-text-2))]">
            {step.narration}
          </p>
        </motion.div>
      </AnimatePresence>

      <div className="mt-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            onChange(Math.max(0, index - 1));
          }}
          disabled={index === 0}
          aria-label="Previous step"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[rgb(var(--cu-line)/0.1)] text-[rgb(var(--cu-text-2))] disabled:opacity-30"
        >
          <ChevronLeft size={15} />
        </button>
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          className="flex h-8 items-center gap-2 rounded-lg bg-[rgb(var(--cu-accent)/0.12)] px-4 text-[11px] font-semibold text-[rgb(var(--cu-accent))]"
        >
          {playing ? <Pause size={13} /> : <Play size={13} />}
          {playing ? "Pause walkthrough" : "Play walkthrough"}
        </button>
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            onChange(Math.min(steps.length - 1, index + 1));
          }}
          disabled={index === steps.length - 1}
          aria-label="Next step"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[rgb(var(--cu-line)/0.1)] text-[rgb(var(--cu-text-2))] disabled:opacity-30"
        >
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}
