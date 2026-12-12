"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Gauge, Lightbulb, X } from "lucide-react";
import { useEffect } from "react";
import type { DiagramNodeData } from "@/types/catchup";

export function NodeDetailSheet({
  nodeId,
  data,
  onClose,
}: {
  nodeId: string | null;
  data: DiagramNodeData | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!nodeId) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nodeId, onClose]);

  return (
    <AnimatePresence>
      {nodeId && data && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 z-40 bg-black/55 backdrop-blur-[2px]"
          />
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className="absolute inset-x-0 bottom-0 z-50 max-h-[72%] overflow-y-auto rounded-t-[22px] border-t border-[rgb(var(--cu-line)/0.12)] bg-[rgb(var(--cu-surface-2))] px-5 pb-7 pt-3 shadow-[0_-24px_60px_-30px_rgba(0,0,0,0.9)]"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[rgb(var(--cu-line)/0.18)]" />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close node details"
              className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-[rgb(var(--cu-line)/0.07)] text-[rgb(var(--cu-text-2))]"
            >
              <X size={15} />
            </button>

            <p className="cu-mono text-[9px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--cu-accent))]">
              {data.kind} · {nodeId}
            </p>
            <h3 className="mt-2 text-[21px] font-semibold tracking-[-0.01em]">{data.label}</h3>
            {data.metric && (
              <p className="cu-mono mt-1.5 text-[12px] font-semibold text-[rgb(var(--cu-accent))]">
                {data.metric}
              </p>
            )}

            <div className="mt-5 space-y-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[rgb(var(--cu-text-3))]">
                  What it does here
                </p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[rgb(var(--cu-text-2))]">
                  {data.role}
                </p>
              </div>
              <div className="flex gap-2.5 rounded-xl border border-[rgb(var(--cu-amber)/0.18)] bg-[rgb(var(--cu-amber)/0.07)] p-3">
                <Gauge size={16} className="mt-0.5 shrink-0 text-[rgb(var(--cu-amber))]" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[rgb(var(--cu-amber))]">
                    Scaling limit
                  </p>
                  <p className="mt-1 text-[12px] leading-relaxed text-[rgb(var(--cu-text-2))]">
                    {data.scalingLimit}
                  </p>
                </div>
              </div>
              <div className="flex gap-2.5 rounded-xl border border-[rgb(var(--cu-accent)/0.16)] bg-[rgb(var(--cu-accent)/0.06)] p-3">
                <Lightbulb size={16} className="mt-0.5 shrink-0 text-[rgb(var(--cu-accent))]" />
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[rgb(var(--cu-accent))]">
                    Why they chose it
                  </p>
                  <p className="mt-1 text-[12px] leading-relaxed text-[rgb(var(--cu-text-2))]">
                    {data.rationale}
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
