"use client";

import { motion } from "framer-motion";
import { Target } from "lucide-react";
import { useMemo } from "react";
import { cn } from "@/components/catchup/ui/primitives";
import { DOMAIN_SHORT } from "@/components/catchup/ui/primitives";
import {
  masteryStats,
  useCatchUpStore,
} from "@/store/catchup/useCatchUpStore";

export function MasteryOverview() {
  // Select primitives/objects, then memoize the derived array: a selector that
  // allocates a fresh array on every call breaks useSyncExternalStore.
  const attempts = useCatchUpStore((s) => s.attempts);
  const srs = useCatchUpStore((s) => s.srs);
  const stats = useMemo(() => masteryStats({ attempts, srs }), [attempts, srs]);

  if (stats.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[rgb(var(--cu-line)/0.12)] p-6 text-center">
        <Target size={22} className="mx-auto text-[rgb(var(--cu-text-3))]" />
        <p className="mt-3 text-[13px] font-medium">No mastery data yet</p>
        <p className="mt-1 text-[11px] leading-relaxed text-[rgb(var(--cu-text-3))]">
          Mark an article learned and answer a few questions — your domain profile appears here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Target size={14} className="text-[rgb(var(--cu-accent))]" />
        <p className="cu-mono text-[9px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--cu-accent))]">
          Mastery by domain
        </p>
      </div>
      <div className="space-y-2.5 rounded-2xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface))] p-4">
        {stats.map((s, i) => (
          <div key={s.domain}>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-medium text-[rgb(var(--cu-text-2))]">
                {DOMAIN_SHORT[s.domain]}
              </span>
              <span className="cu-mono flex items-center gap-2 text-[10px]">
                {s.due > 0 && (
                  <span className="text-[rgb(var(--cu-amber))]">{s.due} due</span>
                )}
                <span className="text-[rgb(var(--cu-text-3))]">
                  {s.correct}/{s.total}
                </span>
                <span className="w-8 text-right font-semibold text-[rgb(var(--cu-accent))]">
                  {s.mastery}%
                </span>
              </span>
            </div>
            <div className="mt-1.5 h-[4px] overflow-hidden rounded-full bg-[rgb(var(--cu-line)/0.08)]">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${s.mastery}%` }}
                transition={{ delay: i * 0.05, duration: 0.6, ease: "easeOut" }}
                className={cn(
                  "h-full rounded-full",
                  s.mastery < 40
                    ? "bg-[rgb(var(--cu-amber))]"
                    : "bg-[rgb(var(--cu-accent))]",
                )}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
